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
from caption_groups import (DEFAULT_WORDS, FUNCTION_WORDS, checked_words, cue_srt, group_transcript, grouped_srt,
                            over_limit, phrase_text, split_words, stamp, sustained_word, word_count, word_token)
import transcript_export

ROOT = Path(__file__).resolve().parent


def stage(text, lo, hi, expected=0):
    """Progress line read by the Media Tools app; harmless in Terminal.

    The step owns lo..hi percent of the whole job. expected is its usual length in
    seconds when it can't report its own progress; 0 means it prints VFFRACTION lines.
    """
    print(f'VFPHASE {lo} {hi} {expected} {text}', flush=True)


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


def write_run(work, *, title, duration, lead, cues, precision, transcript, language, origin, grouping=None,
              words=DEFAULT_WORDS):
    """Write a finished run into its (still hidden) folder. Returns ({'premiere','srt','share'} paths, screens, over).

    cues are saved-recording times. grouping is word-timestamp data for phrase captions, regrouped
    to at most `words` words each; without it (cue-only subtitles) the Captions SRT follows the
    subtitle cues themselves, and `over` counts the ones with more words than that."""
    review = work / transcript_export.REVIEW
    review.mkdir(exist_ok=True)
    names = transcript_export.file_names(title)
    premiere_name, srt_name, share_name = names['premiere'], names['srt'], names['share']
    document = transcript_export.share_document(title, cues, precision, transcript, duration, origin, lead, language,
                                                words=words)
    # One transcript, two copies: the names say who each is for.
    transcript_export.write_share(work / premiere_name, document)
    transcript_export.write_share(work / share_name, document)
    notes, over = [], 0
    if grouping is not None:
        grouped = group_transcript(grouping, lead, duration, words)
        (work / srt_name).write_text(grouped_srt(grouped), encoding='utf-8')
        (review / 'REVIEW ONLY - Flagged Captions.srt').write_text(grouped_srt(grouped, True), encoding='utf-8')
        # Word-highlight input for After Effects (Import Word Highlight Captions.jsx reads cues[].words).
        (review / 'grouped-timings.json').write_text(json.dumps({
            'lead_seconds': lead, 'duration_seconds': duration,
            'grouping': 'Local rules; wording, musical emphasis and timing not verified', 'cues': grouped
        }, indent=2, ensure_ascii=False), encoding='utf-8')
        screens = len(grouped)
        notes = [f'Cue {i}: {c["text"]}\n  ' + ' '.join(c['flags']) for i, c in enumerate(grouped, 1) if c['flags']]
        layout = (f'Phrases of at most {words} word{"s" if words != 1 else ""}, with no gaps: each caption stays until the next begins. '
                  'The SRT shows each one {lead:g} s early for reading; the transcript keeps the spoken times.')
    else:
        text, screens = cue_srt(cues, lead)
        (work / srt_name).write_text(text, encoding='utf-8')
        over = over_limit(cues, words)
        layout = ('One caption per subtitle cue, as the source timed them, shown {lead:g} s early for reading. '
                  'This source has no word times, so there is no word-highlight file.')
        if over:
            layout += (f' {over} of these captions have more than {words} words. The source only timed whole '
                       'sentences, so they could not be split exactly. To split them, make captions again with '
                       'Transcribe on this Mac (Generate word timings for this excerpt).')
    timing = ('word timings (each word has its own time)' if precision == 'word'
              else 'whole-caption timings only (no per-word times)')
    (work / transcript_export.REVIEW / 'START HERE.txt').write_text(
        f'{title}\n\n'
        f'{premiere_name}\n  Choose this in Premiere’s Import Styled Captions panel (recommended). It has {timing}.\n\n'
        f'{srt_name}\n  Captions to import into Premiere, After Effects or any editor. ' + layout.format(lead=lead) + '\n\n'
        f'{share_name}\n  The same transcript, to send for finding short clips. It needs no audio and no explanation:\n'
        '  every caption has start and end seconds' + (', and the full-video time too' if document['cues'] and 'source_start' in document['cues'][0] else '') + '.\n\n'
        'Everything in this Source and Review folder is for checking only; nothing here needs sending.\n\n'
        f'Transcript source: {transcript.get("provider")}' + (f' · {transcript.get("name")}' if transcript.get('name') else '') +
        f'. Timing: {"word by word" if precision == "word" else "whole captions"}.\n'
        'Review the wording before publishing. Automatic captions and transcription can mishear names and scripture.\n\n'
        'REVIEW NOTES\n' + ('\n\n'.join(notes) if notes else 'No automatic flags. Review is still needed.') + '\n',
        encoding='utf-8')
    return {purpose: work / name for purpose, name in names.items()}, screens, over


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


def finish_run(work, captions_dir, args, *, title, duration, cues, precision, transcript, language, origin,
               grouping, manifest):
    """Write the files, the local manifest and publish the run. Returns (run, {purpose: path}, screens, over)."""
    stage('Writing captions', 94, 99.9, 2)
    files, screens, over = write_run(work, title=title, duration=duration, lead=args.lead, cues=cues,
                                          precision=precision, transcript=transcript, language=language,
                                          origin=origin, grouping=grouping, words=args.words)
    # The local manifest keeps this Mac's paths; the shared transcript never does.
    (work / transcript_export.REVIEW / 'run.json').write_text(json.dumps(dict(manifest, **{
        'title': title, 'origin': origin, 'lead_seconds': args.lead, 'words_per_caption': args.words,
        'duration_seconds': duration, 'timing_precision': precision, 'transcript': transcript,
        'created': datetime.now().isoformat(timespec='seconds'), 'grouping_version': 4,
        'files': {purpose: path.name for purpose, path in files.items()}}), indent=2, ensure_ascii=False),
        encoding='utf-8')
    run = transcript_export.publish_run(work, captions_dir)
    return run, {purpose: run / path.name for purpose, path in files.items()}, screens, over


def report(run, captions_dir, files, screens, over, precision, transcript, words):
    print(f'Finished: {screens} captions.\n' + '\n'.join(str(files[p]) for p in transcript_export.PURPOSES), flush=True)
    print('VFRESULT ' + json.dumps({
        'folder': str(run), 'recording_folder': str(captions_dir.parent), 'review_folder': str(run / transcript_export.REVIEW),
        'files': {p: str(files[p]) for p in transcript_export.PURPOSES}, 'srt': str(files['srt']), 'screens': screens,
        'precision': precision, 'transcript': transcript['kind'], 'words': words, 'over_limit': over},
        ensure_ascii=False), flush=True)


def read_share(path):
    """A finished run's transcript (PREMIERE CAPTIONS or SEND FOR SHORTS, any name), checked, as the
    pieces a run is made from."""
    try:
        doc = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        raise ValueError('Couldn’t read the earlier transcript. It may have been moved or changed.') from None
    if not isinstance(doc, dict) or doc.get('schema') != transcript_export.SCHEMA or not isinstance(doc.get('cues'), list):
        raise ValueError('That file isn’t a Media Tools transcript (PREMIERE CAPTIONS or SEND FOR SHORTS).')
    if doc.get('schema_version', 0) > transcript_export.SCHEMA_VERSION:
        raise ValueError('That transcript was made by a newer version of Media Tools. Update the app first.')
    precision = 'word' if doc.get('timing_precision') == 'word' else 'cue'
    cues = []
    for row in doc['cues']:
        cue = {'start': float(row['start']), 'end': float(row['end']), 'text': str(row['text'])}
        if precision == 'word' and row.get('words'):
            cue['words'] = [{'word': str(w['word']), 'start': float(w['start']), 'end': float(w['end'])} for w in row['words']]
        cues.append(cue)
    if not cues:
        raise ValueError('The earlier transcript has no captions in it.')
    source, time_origin = doc.get('source') or {}, doc.get('time_origin') or {}
    origin = {'url': source.get('url'), 'video_id': source.get('video_id'), 'site': source.get('site'),
              'source_title': source.get('title')}
    if 'source_in_point_seconds' in time_origin:
        origin['source_in_point'] = float(time_origin['source_in_point_seconds'])
        origin['in_point_exact'] = 'note' not in time_origin
    origin = {k: v for k, v in origin.items() if v not in (None, '')}
    duration = float(doc.get('duration_seconds') or 0) or max(c['end'] for c in cues)
    return doc, {'cues': cues, 'precision': precision, 'transcript': doc.get('transcript') or {'kind': 'unknown'},
                 'language': doc.get('language'), 'origin': origin, 'duration': duration}


def rebuild(args):
    """New captions from an earlier run's transcript: no audio, no model, no transcribing.

    The spoken times are reused exactly; only the phrase breaks and the reading lead change.
    The earlier run is left as it is, and the new one gets the next Run number."""
    doc, parts = read_share(args.rebuild)
    earlier = args.rebuild.resolve().parent
    captions_dir = args.captions_dir or earlier.parent
    title = args.title or doc.get('title') or earlier.parent.parent.name
    signal.signal(signal.SIGTERM, stop)
    stage('Reading the earlier transcript', 2, 50, 1)
    work = transcript_export.start_run(captions_dir)
    try:
        review = work / transcript_export.REVIEW
        review.mkdir()
        shutil.copy2(args.rebuild, review / f'Transcript from {earlier.name}.json')
        cues, precision = parts['cues'], parts['precision']
        grouping = None
        if precision == 'word':
            grouping = {'segments': [{'text': c['text'], 'words': c['words']} for c in cues if c.get('words')]}
        run, files, screens, over = finish_run(
            work, captions_dir, args, title=title, duration=parts['duration'], cues=cues, precision=precision,
            transcript=parts['transcript'], language=parts['language'], origin=parts['origin'], grouping=grouping,
            manifest={'rebuilt_from': str(earlier)})
    except BaseException:
        transcript_export.discard_run(work)
        raise
    report(run, captions_dir, files, screens, over, precision, parts['transcript'], args.words)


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
    parser.add_argument('--words', default=str(DEFAULT_WORDS), help='Most words per caption, 1 to 12 (default 4).')
    parser.add_argument('--rebuild', type=Path, help='Make new captions from a finished run\'s transcript '
                                                     '(PREMIERE CAPTIONS or SEND FOR SHORTS JSON), '
                                                     'without transcribing again. Earlier runs are left as they are.')
    args = parser.parse_args()
    try:
        args.words = checked_words(args.words)
    except ValueError as error:
        parser.error(str(error))
    if args.rebuild:
        if not math.isfinite(args.lead) or not 0 <= args.lead <= 5:
            parser.error('Reading lead must be between 0 and 5 seconds.')
        return rebuild(args)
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
        run, files, screens, over = finish_run(
            work, captions_dir, args, title=title, duration=duration, cues=cues, precision=precision,
            transcript=transcript, language=language, origin=origin, grouping=grouping,
            manifest={'source': str(args.source.resolve()), 'track': info if args.track else None,
                      'reused_transcript': str(args.transcript) if args.transcript else None})
    except BaseException:
        transcript_export.discard_run(work)
        raise
    report(run, captions_dir, files, screens, over, precision, transcript, args.words)
    if args.gui:
        subprocess.run(['/usr/bin/open', '-R', str(files['premiere'])], check=True)
        dialog('on run argv\ndisplay dialog ("Ready. Choose 01 - PREMIERE CAPTIONS in Premiere’s Import Styled Captions panel, or import 02 - CAPTIONS SRT into any editor. Send 03 - SEND FOR SHORTS to whoever picks the clips.\n\n" & item 1 of argv) buttons {"OK"} default button "OK" with title "Prepare Captions"\nend run', run)


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('Cancelled.'); sys.exit(0)
    except Exception as exc:
        print(f'Could not finish: {exc}', file=sys.stderr); sys.exit(1)
