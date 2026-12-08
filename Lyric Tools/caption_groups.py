"""Phrase captions from timed words, with a ceiling on words per caption. Standard library only.

prepare_lyrics.py writes the Captions SRT with it, and the Media Tools server uses it to preview
how a recording will break up before anything is written.

The words-per-caption number is a ceiling for the whole caption as shown, however Premiere wraps
it onto lines. Within it, a caption prefers to end at a pause or a punctuation mark. Words are
never dropped, reordered or respelled, and repeats are kept. A track timed only by whole cues
(most uploaded subtitles) can't be split honestly: those cues are kept as they are, and the
ones over the limit are counted so the editor can choose word timings instead.
"""
import math
import re

DEFAULT_WORDS = 4
MAX_WORDS = 12
# Function words should normally travel with the phrase they introduce.
FUNCTION_WORDS = set("a an the of to and but for with my your his our their so if i you he she we they those these who that in on at from by".split())


def checked_words(value):
    """A words-per-caption ceiling from 1 to 12."""
    try:
        words = int(value)
    except (TypeError, ValueError):
        raise ValueError('Words per caption must be a whole number from 1 to 12.') from None
    if str(value).strip() not in (str(words), f'{words}.0') or not 1 <= words <= MAX_WORDS:
        raise ValueError('Words per caption must be a whole number from 1 to 12.')
    return words


def stamp(ms):
    hours, ms = divmod(ms, 3600000)
    minutes, ms = divmod(ms, 60000)
    seconds, ms = divmod(ms, 1000)
    return f'{hours:02}:{minutes:02}:{seconds:02},{ms:03}'


def phrase_text(words):
    return re.sub(r'\s+([,.;:!?])', r'\1', ' '.join(w['word'].strip() for w in words)).strip()


def word_count(text):
    return len(str(text).split())


def word_token(word):
    return word['word'].strip().lower().strip(".,!?;:\"'")


def sustained_word(words, i):
    """A conservative timing hint, not a claim of musical emphasis."""
    w = words[i]
    before = w['start'] - words[i-1]['end'] if i else float('inf')
    after = words[i+1]['start'] - w['end'] if i+1 < len(words) else float('inf')
    return w['end'] - w['start'] >= 1.2 and before >= .65 and after >= .35


def split_words(words, limit=None):
    """Short phrases. limit is the most words a caption may hold (1–12); None keeps the older
    rule: about four words, up to seven when that avoids a dangling fragment."""
    n = len(words)
    most = limit or 7
    target = 4 if limit is None else (limit if limit <= 4 else round((4 + limit) / 2))
    long_from = max(5, target + 1)
    costs, nexts = [float('inf')] * (n + 1), [n] * (n + 1)
    costs[n] = 0
    for i in range(n - 1, -1, -1):
        for j in range(i + 1, min(i + most, n) + 1):
            chunk = words[i:j]
            # Keep sentences and substantial pauses; brief pauses after linking
            # words ("so ... I") aren't reliable phrase boundaries in singing.
            blocked = False
            for k in range(i, j-1):
                gap = words[k+1]['start']-words[k]['end']
                sentence = re.search(r'[.!?;]$', words[k]['word'].strip())
                if sentence or gap >= 2 or (gap >= .55 and word_token(words[k]) not in FUNCTION_WORDS):
                    blocked = True; break
            if blocked:
                continue
            count = word_count(phrase_text(chunk))
            if count > most and j > i + 1:
                break
            cost = 2 + abs(count - target) * .8 + max(0, count - long_from) * 1.1
            if i > 0 and word_token(chunk[0]) == 'of':
                cost += 5
            ending = chunk[-1]['word'].strip()
            isolated_hold = j == i+1 and sustained_word(words, i)
            if j < n and word_token(chunk[-1]) in FUNCTION_WORDS and not isolated_hold:
                cost += 7
            if count <= 2 and all(word_token(w) in FUNCTION_WORDS for w in chunk) and not isolated_hold:
                cost += 12
            # Avoid short flashing fragments; a sustained isolated word is different.
            display_span = (words[j]['start'] if j < n else chunk[-1]['end']) - chunk[0]['start']
            if display_span < .8:
                cost += 5
            if j == i+1 and sustained_word(words, i):
                cost -= 6
            if re.search(r'[,.;:!?]$', ending):
                cost -= 2
            # A gap after this chunk is a natural place to change caption.
            if limit is not None and j < n and words[j]['start'] - chunk[-1]['end'] >= .3:
                cost -= 1
            if cost + costs[j] < costs[i]:
                costs[i], nexts[i] = cost + costs[j], j
    chunks = []
    i = 0
    while i < n:
        j = nexts[i]
        chunks.append(words[i:j]); i = j
    return chunks


def group_transcript(data, lead, duration, limit=None):
    """Captions from word-timed segments: {'start_ms', 'end_ms', 'text', 'words', 'flags', ...}.

    Each caption shows `lead` seconds before its first word and stays until the next begins.
    Segment boundaries are kept: separate segments are never joined."""
    if not math.isfinite(lead) or not 0 <= lead <= 5:
        raise ValueError('Reading lead must be between 0 and 5 seconds.')
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError('Recording duration must be positive.')
    cues = []
    previous = -1
    for segment in data.get('segments', []):
        words = [dict(w) for w in segment.get('words', []) if w.get('word', '').strip()]
        if not words and segment.get('text', '').strip():
            raise ValueError('This transcript has no word timestamps. Run the installed transcription tool again.')
        for word in words:
            start, end = float(word['start']), float(word['end'])
            if not all(math.isfinite(t) for t in (start, end)) or start < 0 or end < start or start < previous:
                raise ValueError('Invalid or out-of-order word timestamps; no timing guesses were made.')
            word['start'], word['end'] = start, end
            previous = start
        sizes = segment.get('group_word_counts')
        if sizes is not None:
            if any(not isinstance(n, int) or n <= 0 for n in sizes) or sum(sizes) != len(words):
                raise ValueError('Saved phrase groups do not match transcript words.')
            chunks, cursor = [], 0
            for size in sizes:
                chunks.append(words[cursor:cursor+size]); cursor += size
        else:
            chunks = split_words(words, limit)
        for chunk in chunks:
            start_ms = max(0, round((chunk[0]['start'] - lead) * 1000))
            text = phrase_text(chunk)
            cue = {'start_ms': start_ms, 'text': text, 'words': chunk,
                   'sung_start': chunk[0]['start'], 'sung_end': chunk[-1]['end'], 'flags': []}
            cue['flags'].extend(dict.fromkeys(w['timing_note'] for w in chunk if w.get('timing_note')))
            if limit is None and word_count(text) > 5:
                cue['flags'].append('Longer phrase kept together: check text fits the screen.')
            if any(w['end'] - w['start'] < .04 for w in chunk):
                cue['flags'].append('Very short word duration: check timing.')
            if any(w['end'] <= w['start'] for w in chunk):
                cue['flags'].append('Zero-duration word timestamp: check timing.')
            if any(w.get('probability', 1) < .5 for w in chunk):
                cue['flags'].append('Low transcription confidence: check wording.')
            if cues and start_ms <= cues[-1]['start_ms']:
                spoken_ms = round(chunk[0]['start'] * 1000)
                prior = cues[-1]
                if limit is not None and spoken_ms > prior['start_ms']:
                    # The lead would start it no later than the caption before (near the start of
                    # the recording): show it when it is spoken instead, so the limit still holds.
                    cue['start_ms'] = spoken_ms
                    cue['flags'].append('Shown with less early lead: too close to the caption before.')
                    cues.append(cue)
                    continue
                # Words at the very same moment (a zero-length word, say) can't get a caption of
                # their own: join them to the one before rather than drop them or invent a time.
                prior['words'].extend(chunk)
                prior['text'] = phrase_text(prior['words'])
                prior['sung_end'] = cue['sung_end']
                prior['flags'].extend(cue['flags'] + ['Merged coincident starts: review phrase length.'])
            else:
                cues.append(cue)
    if not cues:
        raise ValueError('No timed words found.')
    duration_ms = round(duration * 1000)
    if cues[-1]['start_ms'] >= duration_ms:
        raise ValueError('Last lyric starts beyond the recording duration.')
    for i, cue in enumerate(cues):
        cue['end_ms'] = cues[i + 1]['start_ms'] if i + 1 < len(cues) else duration_ms
        if limit is not None and word_count(cue['text']) > limit:
            cue['flags'].append(f'More than {limit} words: words at the same moment were kept together.')
        if cue['end_ms'] - cue['start_ms'] < 500:
            cue['flags'].append('Very short screen: review readability.')
        if cue['end_ms'] / 1000 - cue['sung_end'] > 5:
            cue['flags'].append('Long hold through silence/instrumental; retained to avoid gaps.')
    return cues


def grouped_srt(cues, mark=False):
    return '\n\n'.join(f"{i}\n{stamp(c['start_ms'])} --> {stamp(c['end_ms'])}\n"
                       + ('★ ' if mark and c['flags'] else '') + c['text']
                       for i, c in enumerate(cues, 1)) + '\n'


def cue_rows(cues, lead):
    """Cue-timed subtitles as (start, end, text): each shown `lead` seconds early, never
    overlapping the next, and never a zero-length caption (its text joins the one before)."""
    rows = []
    for cue in cues:
        start = max(0.0, cue['start'] - lead)
        if rows and start <= rows[-1][0] + .001:
            # Same moment as the caption before: keep the words, in order, on that caption.
            rows[-1][2] = f"{rows[-1][2]} {cue['text']}"
            rows[-1][1] = max(rows[-1][1], cue['end'])
            continue
        if rows:
            rows[-1][1] = min(rows[-1][1], start)
        rows.append([start, cue['end'], cue['text']])
    kept = []
    for row in rows:
        if row[1] > row[0]:
            kept.append(row)
        elif kept:
            kept[-1][2] = f'{kept[-1][2]} {row[2]}'
        else:
            row[1] = row[0] + .5   # a first caption with no length: give it half a second to read
            kept.append(row)
    return kept


def cue_srt(cues, lead):
    """Captions from cue-timed subtitles, as SRT text and the number of captions."""
    rows = cue_rows(cues, lead)
    return '\n'.join(f'{i}\n{stamp(round(a * 1000))} --> {stamp(round(b * 1000))}\n{text}\n'
                     for i, (a, b, text) in enumerate(rows, 1)), len(rows)


def over_limit(cues, limit):
    """How many cue-timed captions have more words than the limit (these can't be split exactly)."""
    return sum(1 for c in cues if word_count(c['text']) > limit)


def plan(cues, precision, limit, lead, duration):
    """Captions for a set of transcript cues, as the Captions SRT will have them.

    Returns {'captions': [{'start', 'end', 'text'}], 'over_limit': n, 'split': bool}.
    Word-timed cues are regrouped to the limit; cue-timed ones are kept as the source timed them."""
    if precision == 'word' and any(c.get('words') for c in cues):
        grouping = {'segments': [{'text': c['text'], 'words': c['words']} for c in cues if c.get('words')]}
        grouped = group_transcript(grouping, lead, duration, limit)
        return {'captions': [{'start': c['start_ms'] / 1000, 'end': c['end_ms'] / 1000, 'text': c['text']}
                             for c in grouped],
                'over_limit': sum(1 for c in grouped if word_count(c['text']) > limit), 'split': True}
    rows = cue_rows(cues, lead)
    return {'captions': [{'start': a, 'end': b, 'text': t} for a, b, t in rows],
            'over_limit': over_limit([{'text': t} for _, _, t in rows], limit), 'split': False}
