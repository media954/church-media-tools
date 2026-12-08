"""Where caption runs go and what is in them. Standard library only.

Each recording has a stable folder with Media/ and Captions/. Every caption run gets its own
numbered folder, Captions/Run 001, Run 002…, published only once it is complete:

  01 - PREMIERE CAPTIONS - <title>.json   the transcript for Import Styled Captions in Premiere (recommended)
  02 - CAPTIONS SRT - <title>.srt         captions to import into any editor
  03 - SEND FOR SHORTS - <title>.json     the same transcript, to share for picking clips (no audio needed)
  Source and Review/                      raw provider data, review copies and the local manifest

Runs made before 1.13.0 hold '<title> - SEND FOR SHORTS.json' and '<title> - Captions.srt';
run_files() finds either naming.
"""
import json
import os
import re
import shutil
import uuid
from pathlib import Path

SCHEMA = 'media-tools/transcript-for-shorts'
SCHEMA_VERSION = 1
RESERVED = {'CON', 'PRN', 'AUX', 'NUL', *(f'COM{i}' for i in range(1, 10)), *(f'LPT{i}' for i in range(1, 10))}
REVIEW = 'Source and Review'
RUN = re.compile(r'^Run (\d{3,})$')


def safe_name(text, limit=120, fallback='Recording'):
    """A file or folder name that works on macOS and Windows: no path or reserved characters,
    no trailing dots or spaces, not a reserved device name, at most `limit` UTF-8 bytes."""
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]', '-', str(text or ''))
    name = ' '.join(name.split()).strip(' .')
    while len(name.encode('utf-8')) > limit:
        name = name[:-1].rstrip(' .')
    if not name:
        name = fallback
    if name.split('.')[0].upper() in RESERVED:
        name = '_' + name
    return name


def start_run(captions_dir):
    """A hidden working folder for a run in progress. Nothing in it counts until publish_run."""
    captions_dir = Path(captions_dir)
    captions_dir.mkdir(parents=True, exist_ok=True)
    work = captions_dir / f'.Run in progress {uuid.uuid4().hex[:8]}'
    work.mkdir()
    return work


def publish_run(work, captions_dir):
    """Give a finished run the next free 'Run NNN' name. Earlier runs are never touched."""
    captions_dir = Path(captions_dir)
    taken = [int(m[1]) for p in captions_dir.iterdir() if (m := RUN.match(p.name))]
    number = max(taken, default=0) + 1
    while True:
        target = captions_dir / f'Run {number:03}'
        if not target.exists():
            try:
                os.rename(work, target)
                return target
            except FileExistsError:
                pass
            except OSError:
                if not target.exists():
                    raise
        number += 1


def discard_run(work):
    shutil.rmtree(work, ignore_errors=True)


def seconds(value):
    return round(float(value), 3)


def share_document(title, cues, precision, transcript, duration, origin=None, lead=0.0, language=None, words=None):
    """The run's transcript (PREMIERE CAPTIONS and SEND FOR SHORTS): readable on its own, no local paths.

    cues: [{'start', 'end', 'text', 'words'?}] in saved-media seconds.
    transcript: {'kind': 'youtube-uploaded'|'youtube-auto'|'whisper', 'provider', 'name'?}.
    origin: {'url', 'video_id', 'site', 'source_title', 'source_in_point', 'in_point_exact'} when known.
    """
    origin = origin or {}
    in_point = float(origin.get('source_in_point') or 0)
    has_source = bool(origin.get('url') or origin.get('video_id'))
    doc = {'schema': SCHEMA, 'schema_version': SCHEMA_VERSION, 'title': title}
    source = {k: origin[v] for k, v in (('title', 'source_title'), ('video_id', 'video_id'), ('url', 'url'),
                                        ('site', 'site')) if origin.get(v)}
    if source:
        doc['source'] = source
    doc['language'] = language or 'unknown'
    doc['transcript'] = {k: v for k, v in transcript.items() if v}
    doc['timing_precision'] = precision
    doc['timing_notes'] = (
        'Each word has its own start and end, measured by the transcript source. A word ends where the next begins.'
        if precision == 'word' else
        'Times are for whole captions (cues), as the source supplied them. There are no per-word times.')
    doc['duration_seconds'] = seconds(duration)
    time_origin = {'basis': 'start and end are seconds from the start of the saved recording.'}
    if has_source:
        time_origin['source_in_point_seconds'] = seconds(in_point)
        time_origin['source_time'] = (
            'source_start and source_end are the same moments in the full original video: '
            'saved-recording time + source_in_point_seconds (already added; do not add it again).')
        if in_point and origin.get('in_point_exact') is False:
            time_origin['note'] = ('This excerpt was cut at the nearest keyframe, so the full-video times may be '
                                   'off by a second or two. Check one moment against the original before relying on it.')
    doc['time_origin'] = time_origin
    if lead:
        doc['captions_srt_reading_lead_seconds'] = seconds(lead)
        doc['captions_srt_note'] = ('The Captions SRT shows each caption this much early, for reading. '
                                    'The times in this file are when the words are spoken, without that lead.')
    if words:
        doc['captions_srt_words_per_caption'] = words
        doc['captions_srt_words_note'] = (
            'The Captions SRT groups the words into captions of at most this many words. The cues below '
            'are the transcript as its source timed it, not those captions.')
    rows = []
    for i, cue in enumerate(cues, 1):
        row = {'index': i, 'start': seconds(cue['start']), 'end': seconds(cue['end']), 'text': cue['text']}
        if has_source:
            row['source_start'] = seconds(cue['start'] + in_point)
            row['source_end'] = seconds(cue['end'] + in_point)
        if precision == 'word' and cue.get('words'):
            row['words'] = [{'word': w['word'].strip(), 'start': seconds(w['start']), 'end': seconds(w['end'])}
                            for w in cue['words'] if w['word'].strip()]
        rows.append(row)
    doc['cues'] = rows
    return doc


# What each file in a run is for, named purpose first so the right one is easy to pick in a file dialog.
# premiere and share hold the same transcript document; the names say who each copy is for.
NAMES = {'premiere': ('01 - PREMIERE CAPTIONS - ', '.json'),
         'srt': ('02 - CAPTIONS SRT - ', '.srt'),
         'share': ('03 - SEND FOR SHORTS - ', '.json')}
# Runs made before 1.13.0, and files already sent to people, use these.
LEGACY = {'srt': ' - Captions.srt', 'share': ' - SEND FOR SHORTS.json'}
PURPOSES = ('premiere', 'srt', 'share')


def file_names(title):
    """{'premiere', 'srt', 'share'}: the file names for a new run."""
    base = safe_name(title, limit=110)
    return {purpose: f'{prefix}{base}{suffix}' for purpose, (prefix, suffix) in NAMES.items()}


def purpose_of(name):
    """'premiere', 'srt' or 'share' for a run file's name (new or earlier naming), else None."""
    name = str(name)
    for purpose, (prefix, suffix) in NAMES.items():
        if name.startswith(prefix) and name.endswith(suffix) and len(name) > len(prefix) + len(suffix):
            return purpose
    for purpose, suffix in LEGACY.items():
        if name.endswith(suffix) and len(name) > len(suffix):
            return purpose
    return None


def title_from(name):
    """The title part of a run file's name."""
    name = str(name)
    for prefix, suffix in NAMES.values():
        if name.startswith(prefix) and name.endswith(suffix):
            return name[len(prefix):-len(suffix)]
    for suffix in LEGACY.values():
        if name.endswith(suffix):
            return name[:-len(suffix)]
    return Path(name).stem


def run_files(run):
    """{purpose: path} for the files in a finished run folder, whichever naming it used.
    Review-only files (in Source and Review) are never included."""
    found = {}
    run = Path(run)
    if not run.is_dir():
        return found
    for path in sorted(run.iterdir()):
        purpose = purpose_of(path.name) if path.is_file() else None
        if purpose and purpose not in found:
            found[purpose] = path
    return found


def transcript_file(run):
    """The run's transcript document (the Premiere captions, else the SEND FOR SHORTS copy), or None."""
    files = run_files(run)
    return files.get('premiere') or files.get('share')


def write_share(path, document):
    Path(path).write_text(json.dumps(document, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
