"""Read subtitle tracks (YouTube json3, WebVTT, SRT) into clean, ordered cues.

Standard library only: the Media Tools server and prepare_lyrics.py both use it, and the
YouTube-captions route must work on a Mac with no speech model installed.

A cue is {'start', 'end', 'text'} in seconds, plus 'words' [{'word', 'start', 'end'}] when
the track itself carries word times. Word times are never invented: a cue's duration is not
shared out across its words. YouTube's automatic captions give each word's start; a word's
end is the next word's start (or its line's end), which the track implies.

Automatic captions "roll": each new line is shown again under the next one, and short
"settle" cues repeat what is already on screen. Those repeats are dropped. A line said again
later (a chorus, "Amen. Amen.") is kept, because it is not on screen when it starts.
"""
import html
import json
import re
from pathlib import Path

TAG = re.compile(r'<[^>]*>')
VTT_TIME = r'(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})'
SRT_TIME = r'(\d+):(\d{1,2}):(\d{2})[,.](\d{1,3})'
INLINE = re.compile(r'<' + VTT_TIME + r'>')
SETTLE = 0.05   # seconds: YouTube's "settle" cues last 10 ms


def seconds(h, m, s, ms):
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms.ljust(3, '0')[:3]) / 1000


def clean(text):
    """Visible text of a caption line: tags removed, entities decoded, spaces tidied."""
    return ' '.join(html.unescape(TAG.sub('', text)).replace('​', '').split())


def tokens(text):
    return clean(text).split()


# ---------- Formats ----------

def read_srt(text):
    cues = []
    pattern = re.compile(SRT_TIME + r'\s*-->\s*' + SRT_TIME)
    for block in re.split(r'\n\s*\n', text.replace('\r\n', '\n').replace('\r', '\n').strip()):
        lines = block.split('\n')
        for i, line in enumerate(lines):
            match = pattern.search(line)
            if match:
                n = match.groups()
                cues.append({'start': seconds(*n[:4]), 'end': seconds(*n[4:]),
                             'lines': [clean(x) for x in lines[i + 1:] if clean(x)]})
                break
    return cues, False


def read_vtt(text):
    """WebVTT, including YouTube's karaoke lines: `word<00:00:01.500><c> next</c>`."""
    cues, timed = [], False
    pattern = re.compile(VTT_TIME + r'\s*-->\s*' + VTT_TIME)
    # Read line by line: YouTube puts a line holding one space inside a cue, so splitting on
    # "blank-looking" lines would cut a cue from its own text. Only a truly empty line ends a cue.
    lines = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    for i, line in enumerate(lines):
        match = pattern.search(line)
        if match:
            n = match.groups()
            start, end = seconds(*n[:4]), seconds(*n[4:])
            cue = {'start': start, 'end': end, 'lines': [], 'stamps': {}}
            # The text runs to the next timing line. A file saved by an editor that strips trailing
            # spaces turns YouTube's one-space line into a real blank, so read past blanks too,
            # leaving out NOTE/STYLE blocks and a cue identifier just before the next timing line.
            following = []
            for raw in lines[i + 1:]:
                if pattern.search(raw):
                    break
                following.append(raw)
            paragraphs = [[]]
            for raw in following:
                if raw.strip() == '' and raw == '':
                    paragraphs.append([])
                else:
                    paragraphs[-1].append(raw)
            paragraphs = [p for p in paragraphs if p and not p[0].startswith(('NOTE', 'STYLE', 'REGION'))]
            if len(paragraphs) > 1 and len(paragraphs[-1]) == 1 and following and following[-1] != '':
                paragraphs.pop()   # an identifier line for the next cue
            body = [raw for p in paragraphs for raw in p]
            for raw in body:
                if not clean(raw):
                    continue
                cue['lines'].append(clean(raw))
                if INLINE.search(raw):
                    timed = True
                    # parts = [text0, h, m, s, ms, text1, h, m, s, ms, text2, ...]; text0 starts with the cue.
                    parts = INLINE.split(raw)
                    words = [(start, w) for w in tokens(parts[0])]
                    for k in range(1, len(parts), 5):
                        at = seconds(*parts[k:k + 4])
                        words += [(at, w) for w in tokens(parts[k + 4])]
                    cue['stamps'][len(cue['lines']) - 1] = words
            cues.append(cue)
    return cues, timed


def read_json3(text):
    """YouTube's own format. Automatic tracks give each word an offset (tOffsetMs)."""
    data = json.loads(text)
    cues, timed = [], False
    for event in data.get('events') or []:
        segs = event.get('segs') or []
        if 'tStartMs' not in event or not segs:
            continue
        start = event['tStartMs'] / 1000
        end = start + (event.get('dDurationMs') or 0) / 1000
        line = clean(''.join(s.get('utf8', '') for s in segs))
        if not line:
            continue
        offsets = [s for s in segs if 'tOffsetMs' in s]
        words = None
        if len(segs) > 1 and len(offsets) >= len(segs) - 1:
            words = []
            for s in segs:
                at = start + s.get('tOffsetMs', 0) / 1000
                words += [(at, w) for w in tokens(s.get('utf8', ''))]
            # One timed piece holding several words can't be split honestly.
            if any(len(tokens(s.get('utf8', ''))) > 1 for s in segs):
                words = None
            else:
                timed = True
        cues.append({'start': start, 'end': end, 'lines': [line], 'stamps': {0: words} if words else {}})
    return cues, timed


def read_track(path):
    """(cues, precision) from a track file; precision is 'word' or 'cue'."""
    path = Path(path)
    text = path.read_text(encoding='utf-8-sig', errors='replace')
    suffix = path.suffix.lower()
    if suffix == '.json3' or (suffix == '.json' and text.lstrip().startswith('{')):
        raw, timed = read_json3(text)
    elif suffix == '.vtt' or text.lstrip().startswith('WEBVTT'):
        raw, timed = read_vtt(text)
    elif suffix == '.srt':
        raw, timed = read_srt(text)
    else:
        raise ValueError(f'“{path.name}” isn’t a subtitle format Media Tools reads (SRT, VTT or YouTube JSON3).')
    cues, timed = tidy(raw, timed, rolling=not suffix.startswith('.json'))
    if not cues:
        raise ValueError('This subtitle track has no captions in it.')
    return cues, ('word' if timed else 'cue')


# ---------- Rolling captions ----------

def tidy(raw, timed, rolling=True):
    """(cues, timed): ordered cues with rolling repeats removed, overlaps trimmed and words attached.

    timed comes back False when some new line of several words has no stamps: the track
    then only has cue timing, and no word gets a made-up time. rolling=False (YouTube JSON3,
    which never repeats a line) keeps every line."""
    raw = sorted((c for c in raw if c['end'] >= c['start']), key=lambda c: (c['start'], c['end']))
    out, recent, previous_end = [], [], -1.0
    for cue in raw:
        lines = cue['lines']
        if not lines:
            continue
        on_screen = [x for x in lines if x in recent]
        # A settle cue only re-shows what is already there.
        if rolling and cue['end'] - cue['start'] < SETTLE and len(on_screen) == len(lines):
            continue
        overlapping = cue['start'] < previous_end - 0.001
        fresh = []   # (index, line)
        stamps = cue.get('stamps') or {}
        for index, line in enumerate(lines):
            last = index == len(lines) - 1
            # A line carrying word stamps is the one being spoken now, so it is always new.
            if not rolling or index in stamps:
                fresh.append((index, line))
                continue
            # A line repeated as context above a new line, or still showing from the cue before.
            if line in recent and (not last or overlapping):
                continue
            fresh.append((index, line))
        if not fresh:
            previous_end = max(previous_end, cue['end'])
            continue
        text = ' '.join(line for _, line in fresh)
        item = {'start': cue['start'], 'end': cue['end'], 'text': text}
        if timed:
            words = []
            for index, line in fresh:
                found = stamps.get(index)
                if found:
                    words += found
                elif len(line.split()) == 1:
                    words.append((cue['start'], line))   # a one-word line starts with its cue
                else:
                    timed = False                         # several words, no stamps: cue timing only
            item['_words'] = words
        out.append(item)
        recent = (recent + [line for _, line in fresh])[-3:]
        previous_end = max(previous_end, cue['end'])
    # Each caption ends by the time the next one starts (rolling cues overlap on screen).
    for i, item in enumerate(out[:-1]):
        nxt = out[i + 1]['start']
        if nxt > item['start']:
            item['end'] = min(item['end'], nxt)
    if timed:
        attach_words(out)
    else:
        for item in out:
            item.pop('_words', None)
    return out, timed


def attach_words(cues):
    """Word times from the stamps: each word ends where the next begins, or at its cue's end."""
    flat = []
    for cue in cues:
        for at, word in cue.pop('_words', []):
            flat.append([cue, at, word])
    last_start = 0.0
    for i, (cue, at, word) in enumerate(flat):
        at = max(at, last_start, cue['start'])   # stamps never run backwards
        flat[i][1] = last_start = min(at, cue['end'])
    for i, (cue, at, word) in enumerate(flat):
        following = flat[i + 1][1] if i + 1 < len(flat) and flat[i + 1][0] is cue else cue['end']
        cue.setdefault('words', []).append({'word': word, 'start': round(at, 3),
                                            'end': round(max(at, min(following, cue['end'])), 3)})
    for cue in cues:
        if 'words' in cue:
            cue['text'] = ' '.join(w['word'] for w in cue['words'])


# ---------- Excerpts and output ----------

def clip(cues, start, end):
    """The part of a full-length track inside [start, end), re-timed to start at 0."""
    out = []
    for cue in cues:
        if cue['end'] <= start or cue['start'] >= end:
            continue
        item = {'start': round(max(cue['start'], start) - start, 3), 'end': round(min(cue['end'], end) - start, 3),
                'text': cue['text']}
        if 'words' in cue:
            words = [{'word': w['word'], 'start': round(max(w['start'], start) - start, 3),
                      'end': round(min(w['end'], end) - start, 3)}
                     for w in cue['words'] if start <= w['start'] < end]
            if not words:
                continue
            item['words'] = words
            item['text'] = ' '.join(w['word'] for w in words)
        if item['end'] > item['start'] or item.get('words'):
            out.append(item)
    return out


def stamp(value):
    ms = max(0, round(value * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'


def to_srt(cues):
    return '\n'.join(f"{i}\n{stamp(c['start'])} --> {stamp(c['end'])}\n{c['text']}\n"
                     for i, c in enumerate(cues, 1))


# yt-dlp names a subtitle file <template>.<language>.<ext>. Formats in order of preference:
# json3 and vtt keep YouTube's word times; srt is the fallback.
TRACK_FORMATS = ('json3', 'vtt', 'srt', 'srv3', 'ttml')


def pick_track(folder, language):
    """The one file for this language from a yt-dlp subtitle download, chosen the same way every time."""
    folder = Path(folder)
    for ext in TRACK_FORMATS:
        found = sorted(p for p in folder.iterdir() if p.is_file() and p.name.endswith(f'.{language}.{ext}'))
        if found:
            return found[0]
    raise ValueError('YouTube didn’t return that subtitle track.')
