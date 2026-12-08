"""Local Whisper -> short single-line lyric cues, early and gapless.

No assistant/API calls. Rule-based grouping is a draft, not musical analysis.
Original Whisper outputs are retained. AE projects are never opened or edited.
"""
import argparse
from datetime import datetime
import json
import math
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys

from lyric_paths import ffmpeg, output_root
from caption_tracks import clip, read_track
import transcript_export

ROOT = Path(__file__).resolve().parent


def stage(text, lo, hi, expected=0):
    """Progress line read by the Media Tools app; harmless in Terminal.

    The step owns lo..hi percent of the whole job. expected is its usual length in
    seconds when it can't report its own progress; 0 means it prints VFFRACTION lines.
    """
    print(f'VFPHASE {lo} {hi} {expected} {text}', flush=True)


def stamp(ms):
    hours, ms = divmod(ms, 3600000)
    minutes, ms = divmod(ms, 60000)
    seconds, ms = divmod(ms, 1000)
    return f'{hours:02}:{minutes:02}:{seconds:02},{ms:03}'


def phrase_text(words):
    return re.sub(r'\s+([,.;:!?])', r'\1', ' '.join(w['word'].strip() for w in words)).strip()


# Function words should normally travel with the phrase they introduce.
FUNCTION_WORDS = set("a an the of to and but for with my your his our their so if i you he she we they those these who that in on at from by".split())

def word_token(word):
    return word['word'].strip().lower().strip(".,!?;:\"'")


def sustained_word(words, i):
    """A conservative timing hint, not a claim of musical emphasis."""
    w = words[i]
    before = w['start'] - words[i-1]['end'] if i else float('inf')
    after = words[i+1]['start'] - w['end'] if i+1 < len(words) else float('inf')
    return w['end'] - w['start'] >= 1.2 and before >= .65 and after >= .35


def split_words(words):
    """Short phrases, with up to seven words when that avoids a dangling fragment."""
    n = len(words)
    costs, nexts = [float('inf')] * (n + 1), [n] * (n + 1)
    costs[n] = 0
    for i in range(n - 1, -1, -1):
        for j in range(i + 1, min(i + 7, n) + 1):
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
            count = len(phrase_text(chunk).split())
            if count > 7 and j > i + 1:
                break
            cost = 2 + abs(count - 4) * .8 + max(0, count-5)*1.1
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
            if cost + costs[j] < costs[i]:
                costs[i], nexts[i] = cost + costs[j], j
    chunks = []
    i = 0
    while i < n:
        j = nexts[i]
        chunks.append(words[i:j]); i = j
    return chunks


def group_transcript(data, lead, duration):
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
        # Keep original segment boundaries; never join separate segments by default.
        sizes = segment.get('group_word_counts')
        if sizes is not None:
            if any(not isinstance(n, int) or n <= 0 for n in sizes) or sum(sizes) != len(words):
                raise ValueError('Saved phrase groups do not match transcript words.')
            chunks, cursor = [], 0
            for size in sizes:
                chunks.append(words[cursor:cursor+size]); cursor += size
        else:
            chunks = split_words(words)
        for chunk in chunks:
            start_ms = max(0, round((chunk[0]['start'] - lead) * 1000))
            cue = {'start_ms': start_ms, 'text': phrase_text(chunk), 'words': chunk,
                   'sung_start': chunk[0]['start'], 'sung_end': chunk[-1]['end'], 'flags': []}
            cue['flags'].extend(dict.fromkeys(w['timing_note'] for w in chunk if w.get('timing_note')))
            if len(phrase_text(chunk).split()) > 5:
                cue['flags'].append('Longer phrase kept together: check text fits the screen.')
            if any(w['end'] - w['start'] < .04 for w in chunk):
                cue['flags'].append('Very short word duration: check timing.')
            if any(w['end'] <= w['start'] for w in chunk):
                cue['flags'].append('Zero-duration word timestamp: check timing.')
            if any(w.get('probability', 1) < .5 for w in chunk):
                cue['flags'].append('Low transcription confidence: check wording.')
            # Clamping early starts at zero can put several cues at the same time.
            # Merge instead of dropping words or inventing onset timings.
            if cues and start_ms <= cues[-1]['start_ms']:
                prior = cues[-1]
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
        if cue['end_ms'] - cue['start_ms'] < 500:
            cue['flags'].append('Very short screen: review readability.')
        if cue['end_ms'] / 1000 - cue['sung_end'] > 5:
            cue['flags'].append('Long hold through silence/instrumental; retained to avoid gaps.')
    return cues


def write_outputs(output, data, lead, duration):
    cues = group_transcript(data, lead, duration)
    def srt(mark=False):
        return '\n\n'.join(f"{i}\n{stamp(c['start_ms'])} --> {stamp(c['end_ms'])}\n"
                           + ('★ ' if mark and c['flags'] else '') + c['text']
                           for i, c in enumerate(cues, 1)) + '\n'
    (output / 'IMPORT - Grouped Lyrics.srt').write_text(srt(), encoding='utf-8')
    (output / 'REVIEW ONLY - Flagged Lyrics.srt').write_text(srt(True), encoding='utf-8')
    (output / 'grouped-timings.json').write_text(json.dumps({
        'lead_seconds': lead, 'duration_seconds': duration,
        'grouping': 'Local rules; wording, musical emphasis and timing not verified', 'cues': cues
    }, indent=2, ensure_ascii=False), encoding='utf-8')
    notes = [f'Cue {i}: {c["text"]}\n  ' + ' '.join(c['flags'])
             for i, c in enumerate(cues, 1) if c['flags']]
    (output / 'START HERE.txt').write_text(
        f'Prepared {len(cues)} short lyric screens, {lead:g} seconds early.\n\n'
        'IMPORT - Grouped Lyrics.srt is the file to import into After Effects.\n'
        'Run Import Editable Lyrics.jsx, choose this SRT, use offset 0 if the recording starts at comp time 0, and choose layout 2.\n'
        'The early reading lead is already included. Do not apply it a second time.\n\n'
        'No gaps between cues: each end equals the next start. The introduction stays blank until the first cue; the last cue holds to the recording end.\n'
        'Raw lyrics.srt and transcript.json are preserved. Review the spelling and sync before Sunday.\n'
        'Grouping uses local rules, not listening or understanding emphasis. Stars are only in REVIEW ONLY - Flagged Lyrics.srt; do not import that copy for the finished video.\n'
        'Flags are timing/confidence checks, not a complete lyric accuracy check. Unflagged words can still be wrong.\n\n'
        'REVIEW NOTES\n' + ('\n\n'.join(notes) if notes else 'No automatic flags. Review is still needed.') + '\n', encoding='utf-8')
    return len(cues)


def grouped_srt(cues, mark=False):
    return '\n\n'.join(f"{i}\n{stamp(c['start_ms'])} --> {stamp(c['end_ms'])}\n"
                       + ('★ ' if mark and c['flags'] else '') + c['text']
                       for i, c in enumerate(cues, 1)) + '\n'


def cue_srt(cues, lead):
    """Captions from cue-timed subtitles: each shown `lead` seconds early, never overlapping the next."""
    rows = []
    for cue in cues:
        start = max(0.0, cue['start'] - lead)
        if rows and start < rows[-1][0] + .001:
            start = rows[-1][0] + .001
        if rows:
            rows[-1][1] = min(rows[-1][1], start)
        rows.append([start, cue['end'], cue['text']])
    rows = [r for r in rows if r[1] > r[0]]
    return '\n'.join(f'{i}\n{stamp(round(a * 1000))} --> {stamp(round(b * 1000))}\n{text}\n'
                     for i, (a, b, text) in enumerate(rows, 1)), len(rows)


def whisper_cues(data):
    """Whisper's own segments, as readable cues with their measured word times."""
    cues = []
    for segment in data.get('segments', []):
        text = (segment.get('text') or '').strip()
        if not text:
            continue
        words = [{'word': w['word'].strip(), 'start': float(w['start']), 'end': float(w['end'])}
                 for w in segment.get('words', []) if w.get('word', '').strip()]
        cue = {'start': float(segment['start']), 'end': float(segment['end']), 'text': text}
        if words:
            cue['words'] = words
        cues.append(cue)
    return cues


def write_run(work, *, title, duration, lead, cues, precision, transcript, language, origin, grouping=None):
    """Write a finished run into its (still hidden) folder. Returns (share, srt, screens).

    cues are saved-recording times. grouping is word-timestamp data for phrase captions; without
    it (cue-only subtitles) the Captions SRT follows the subtitle cues themselves."""
    review = work / transcript_export.REVIEW
    review.mkdir(exist_ok=True)
    share_name, srt_name = transcript_export.file_names(title)
    document = transcript_export.share_document(title, cues, precision, transcript, duration, origin, lead, language)
    transcript_export.write_share(work / share_name, document)
    notes = []
    if grouping is not None:
        grouped = group_transcript(grouping, lead, duration)
        (work / srt_name).write_text(grouped_srt(grouped), encoding='utf-8')
        (review / 'REVIEW ONLY - Flagged Captions.srt').write_text(grouped_srt(grouped, True), encoding='utf-8')
        # Word-highlight input for After Effects (Import Word Highlight Captions.jsx reads cues[].words).
        (review / 'grouped-timings.json').write_text(json.dumps({
            'lead_seconds': lead, 'duration_seconds': duration,
            'grouping': 'Local rules; wording, musical emphasis and timing not verified', 'cues': grouped
        }, indent=2, ensure_ascii=False), encoding='utf-8')
        screens = len(grouped)
        notes = [f'Cue {i}: {c["text"]}\n  ' + ' '.join(c['flags']) for i, c in enumerate(grouped, 1) if c['flags']]
        layout = ('Short phrases with no gaps: each caption stays until the next begins. '
                  'The SRT shows each one {lead:g} s early for reading; the transcript keeps the spoken times.')
    else:
        text, screens = cue_srt(cues, lead)
        (work / srt_name).write_text(text, encoding='utf-8')
        layout = ('One caption per subtitle cue, as the source timed them, shown {lead:g} s early for reading. '
                  'This source has no word times, so there is no word-highlight file.')
    (work / transcript_export.REVIEW / 'START HERE.txt').write_text(
        f'{title}\n\n'
        f'{share_name}\n  The transcript to share for finding short clips. It needs no audio and no explanation:\n'
        '  every caption has start and end seconds' + (', and the full-video time too' if document['cues'] and 'source_start' in document['cues'][0] else '') + '.\n\n'
        f'{srt_name}\n  Captions to import (Premiere, After Effects or any editor). ' + layout.format(lead=lead) + '\n\n'
        f'Transcript source: {transcript.get("provider")}' + (f' · {transcript.get("name")}' if transcript.get('name') else '') +
        f'. Timing: {"word by word" if precision == "word" else "whole captions"}.\n'
        'Review the wording before publishing. Automatic captions and transcription can mishear names and scripture.\n\n'
        'REVIEW NOTES\n' + ('\n\n'.join(notes) if notes else 'No automatic flags. Review is still needed.') + '\n',
        encoding='utf-8')
    return work / share_name, work / srt_name, screens


def track_label(kind):
    return {'youtube-uploaded': 'uploaded', 'youtube-auto': 'auto-generated'}.get(kind, 'subtitle')


def audio_duration(source):
    result = subprocess.run([str(ffmpeg()), '-hide_banner', '-i', str(source)],
                            capture_output=True, text=True)
    match = re.search(r'Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)', result.stderr)
    if not match:
        raise ValueError('Could not read recording duration. Try a regular MP3, WAV, M4A or MP4 file.')
    h, m, s = map(float, match.groups())
    return h * 3600 + m * 60 + s


def dialog(script, *args):
    result = subprocess.run(['/usr/bin/osascript', '-e', script, *map(str, args)], capture_output=True, text=True)
    if result.returncode:
        if '(-128)' in result.stderr:
            raise KeyboardInterrupt
        raise RuntimeError(result.stderr.strip())
    return result.stdout.strip()


def stop(*_):
    raise KeyboardInterrupt


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', nargs='?', type=Path)
    parser.add_argument('--lead', type=float, default=.5)
    parser.add_argument('--gui', action='store_true')
    # Original Whisper is the only mode. 'timing-trial' is still accepted from older launchers.
    parser.add_argument('--mode', choices=['original', 'timing-trial'], default='original', help=argparse.SUPPRESS)
    parser.add_argument('--transcript', type=Path, help='Reuse existing word-timestamp JSON instead of transcribing.')
    parser.add_argument('--track', type=Path, help='Use this subtitle track (SRT, VTT or YouTube JSON3) instead of transcribing.')
    parser.add_argument('--track-info', default='{}', help='JSON: kind (youtube-uploaded/youtube-auto), language, name, basis.')
    parser.add_argument('--origin', default='{}', help='JSON: url, video_id, site, source_title, source_in_point, in_point_exact.')
    parser.add_argument('--captions-dir', type=Path, help='The recording\'s Captions folder; each run gets a Run NNN folder in it.')
    parser.add_argument('--title', help='Title used in the output file names.')
    parser.add_argument('--duration', type=float, help='Recording length in seconds (read from the file when left out).')
    args = parser.parse_args()
    if args.gui:
        args.source = Path(dialog('POSIX path of (choose file with prompt "Choose the recording (MP3, WAV, M4A or MP4)")'))
        answer = dialog('text returned of (display dialog "How many seconds BEFORE the words should each caption appear?\n0.5 is the TOTAL reading lead; 0 means no lead.\nEach phrase will stay until the next begins." default answer "0.5" buttons {"Cancel", "Prepare Captions"} default button "Prepare Captions" with title "Prepare Captions")')
        args.lead = float(answer.replace(',', '.'))
    if args.source is None or not args.source.is_file():
        parser.error('Choose an existing recording.')
    if not math.isfinite(args.lead) or not 0 <= args.lead <= 5:
        parser.error('Reading lead must be between 0 and 5 seconds.')
    if args.mode == 'timing-trial':
        print('Timing trial has been retired; using Original Whisper.', flush=True)
    info, origin = json.loads(args.track_info), json.loads(args.origin)
    title = args.title or args.source.stem
    captions_dir = args.captions_dir or output_root() / transcript_export.safe_name(title) / 'Captions'
    signal.signal(signal.SIGTERM, stop)   # Cancel in the app: leave no half-written run behind
    stage('Reading recording', 2, 3, 1)
    duration = args.duration or audio_duration(args.source)
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError('Could not read recording duration.')
    work = transcript_export.start_run(captions_dir)
    try:
        review = work / transcript_export.REVIEW
        grouping = None
        if args.track:
            stage('Reading the subtitles', 3, 90, 1)
            kind = info.get('kind') or 'subtitles'
            cues, precision = read_track(args.track)
            if info.get('basis', 'source') == 'source':
                # A full-length track: keep the part this recording covers, on its own clock.
                in_point = float(origin.get('source_in_point') or 0)
                cues = clip(cues, in_point, in_point + duration)
            else:
                cues = clip(cues, 0, duration)
            if not cues:
                raise ValueError('The subtitles have no captions inside this recording.')
            review.mkdir()
            shutil.copy2(args.track, review / (f'Original {track_label(kind)} track'
                                               + (f'.{info["language"]}' if info.get('language') else '')
                                               + args.track.suffix))
            transcript = {'kind': kind, 'provider': 'YouTube' if kind.startswith('youtube') else 'Subtitles',
                          'name': info.get('name')}
            language = info.get('language')
            if precision == 'word':
                grouping = {'segments': [{'text': c['text'], 'words': c['words']} for c in cues if c.get('words')]}
        else:
            print('Preparing locally. No assistant or cloud API is used.\nKeep this window open until finished.', flush=True)
            if args.transcript:
                review.mkdir()
                shutil.copy2(args.transcript, review / 'transcript.json')
                raw_srt = args.transcript.parent / 'lyrics.srt'
                if raw_srt.is_file():
                    shutil.copy2(raw_srt, review / 'lyrics.srt')
            else:
                # transcribe.py reports the share of the recording it has worked through.
                stage('Transcribing', 3, 94)
                subprocess.run([sys.executable, str(ROOT / 'transcribe.py'), str(args.source.resolve()), str(review)],
                               check=True)
            grouping = json.loads((review / 'transcript.json').read_text(encoding='utf-8'))
            cues, precision = whisper_cues(grouping), 'word'
            transcript = {'kind': 'whisper', 'provider': 'Whisper large-v3 on this Mac'}
            language = grouping.get('language')
        stage('Writing captions', 94, 99.9, 2)
        share, srt, screens = write_run(work, title=title, duration=duration, lead=args.lead, cues=cues,
                                        precision=precision, transcript=transcript, language=language,
                                        origin=origin, grouping=grouping)
        # The local manifest keeps this Mac's paths; the shared transcript never does.
        (review / 'run.json').write_text(json.dumps({
            'source': str(args.source.resolve()), 'title': title, 'origin': origin, 'track': info if args.track else None,
            'reused_transcript': str(args.transcript) if args.transcript else None, 'lead_seconds': args.lead,
            'duration_seconds': duration, 'timing_precision': precision, 'transcript': transcript,
            'created': datetime.now().isoformat(timespec='seconds'), 'grouping_version': 3,
            'files': {'share': share.name, 'srt': srt.name}}, indent=2, ensure_ascii=False), encoding='utf-8')
        run = transcript_export.publish_run(work, captions_dir)
    except BaseException:
        transcript_export.discard_run(work)
        raise
    share, srt = run / share.name, run / srt.name
    print(f'Finished: {screens} captions.\n{share}\n{srt}', flush=True)
    print('VFRESULT ' + json.dumps({
        'folder': str(run), 'recording_folder': str(captions_dir.parent), 'review_folder': str(run / transcript_export.REVIEW),
        'files': {'share': str(share), 'srt': str(srt)}, 'srt': str(srt), 'screens': screens,
        'precision': precision, 'transcript': transcript['kind']}, ensure_ascii=False), flush=True)
    if args.gui:
        subprocess.run(['/usr/bin/open', '-R', str(share)], check=True)
        dialog('on run argv\ndisplay dialog ("Ready. Send the SEND FOR SHORTS file to whoever picks the clips, and import the Captions SRT into your editor.\n\n" & item 1 of argv) buttons {"OK"} default button "OK" with title "Prepare Captions"\nend run', run)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('Cancelled.'); sys.exit(0)
    except Exception as exc:
        print(f'Could not finish: {exc}', file=sys.stderr); sys.exit(1)
