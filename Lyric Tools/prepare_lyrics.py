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
import subprocess
import sys

from lyric_paths import ffmpeg, output_root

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


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', nargs='?', type=Path)
    parser.add_argument('--lead', type=float, default=.5)
    parser.add_argument('--gui', action='store_true')
    parser.add_argument('--mode', choices=['original', 'timing-trial'], default='original')
    parser.add_argument('--transcript', type=Path, help='Reuse existing word-timestamp JSON instead of transcribing.')
    args = parser.parse_args()
    if args.gui:
        args.source = Path(dialog('POSIX path of (choose file with prompt "Choose the song recording (MP3, WAV, M4A or MP4)")'))
        mode = dialog('button returned of (display dialog "Choose processing mode.\nOriginal: the existing fast method.\nTiming trial: English decoding plus a local word-alignment pass. Slower; singing may still need review." buttons {"Cancel", "Timing trial", "Original"} default button "Original" cancel button "Cancel" with title "Prepare Lyrics")')
        args.mode = 'timing-trial' if mode == 'Timing trial' else 'original'
        answer = dialog('text returned of (display dialog "How many seconds BEFORE singing should each lyric appear?\n0.5 is the TOTAL reading lead; 0 means no lead.\nEach phrase will stay until the next begins." default answer "0.5" buttons {"Cancel", "Prepare Lyrics"} default button "Prepare Lyrics" with title "Prepare Lyrics")')
        args.lead = float(answer.replace(',', '.'))
    if args.source is None or not args.source.is_file():
        parser.error('Choose an existing recording.')
    if not math.isfinite(args.lead) or not 0 <= args.lead <= 5:
        parser.error('Reading lead must be between 0 and 5 seconds.')
    trial = args.mode == 'timing-trial'
    stage('Reading recording', 2, 3, 1)
    duration = audio_duration(args.source)
    stem = re.sub(r'[/\x00-\x1f:]', '-', args.source.stem)[:110]
    output = output_root() / (stem + ' - ' + datetime.now().strftime('%Y-%m-%d %H-%M-%S-%f'))
    print('Preparing locally. No assistant or cloud API is used.\nKeep this window open until finished.', flush=True)
    if args.transcript:
        output.mkdir(parents=True, exist_ok=False)
        shutil.copy2(args.transcript, output / 'transcript.json')
        raw_srt = args.transcript.parent / 'lyrics.srt'
        if raw_srt.is_file():
            shutil.copy2(raw_srt, output / 'lyrics.srt')
    else:
        # transcribe.py reports the share of the recording it has worked through.
        stage('Transcribing', 3, 70 if trial else 94)
        command = [sys.executable, str(ROOT / 'transcribe.py'), str(args.source.resolve()), str(output)]
        if args.mode == 'timing-trial':
            command.append('--english')
        subprocess.run(command, check=True)
    data = json.loads((output / 'transcript.json').read_text(encoding='utf-8'))
    raw_data = data
    timing_status = 'Original word timestamps'
    if args.mode == 'timing-trial':
        # timing_refine reports each phrase it has aligned.
        stage('Aligning timing', 70, 94)
        try:
            from timing_refine import refine
            from copy import deepcopy
            data = deepcopy(data)
            # Group only after alignment, so pause/duration decisions use the
            # best available times. Preserve the timing pass itself unchanged.
            for segment in data.get('segments', []):
                segment.pop('group_word_counts', None)
            data, report = refine(args.source, data)
            timing_status = f"Timing trial: {report.get('accepted', 0)} segments aligned, {report.get('retained', 0)} retained. Not audio-verified."
        except Exception as exc:
            # The original transcript remains a usable result if alignment fails.
            report = {'status': 'failed', 'error': str(exc)}
            timing_status = 'Alignment unavailable: original timings retained. ' + str(exc)
            print(timing_status, flush=True)
        for segment in data.get('segments', []):
            segment['group_word_counts'] = [len(c) for c in split_words(segment.get('words', []))]
        data['grouping_version'] = 3
        (output / 'timing-report.json').write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
        (output / 'aligned-transcript.json').write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding='utf-8')
    if args.mode == 'timing-trial':
        from timing_review import write_review
        write_review(output, args.source, raw_data, data, report)
    stage('Grouping captions', 94 if not trial else 96, 99.9, 2)
    count = write_outputs(output, data, args.lead, duration)
    with (output / 'START HERE.txt').open('a', encoding='utf-8') as notes:
        notes.write('\nPROCESSING MODE\n' + timing_status + '\n')
    (output / 'source.json').write_text(json.dumps({'source': str(args.source.resolve()), 'reused_transcript': str(args.transcript) if args.transcript else None, 'mode': args.mode, 'lead_seconds': args.lead, 'grouping_version': 3}, indent=2))
    print(f'Finished: {count} screens.\n{output / "IMPORT - Grouped Lyrics.srt"}', flush=True)
    print('VFRESULT ' + json.dumps({'folder': str(output), 'srt': str(output / 'IMPORT - Grouped Lyrics.srt'),
                                    'screens': count}), flush=True)
    if args.gui:
        subprocess.run(['/usr/bin/open', str(output)], check=True)
        dialog('on run argv\ndisplay dialog ("Ready! Import IMPORT - Grouped Lyrics.srt into AE with layout 2. Review wording and timing first.\n\n" & item 1 of argv) buttons {"OK"} default button "OK" with title "Prepare Lyrics"\nend run', output)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('Cancelled.'); sys.exit(0)
    except Exception as exc:
        print(f'Could not finish: {exc}', file=sys.stderr); sys.exit(1)
