"""Local transcription; preserves source and writes a separate output directory."""
import argparse
import json
import os
from pathlib import Path

from lyric_paths import bin_dir, models_dir

ROOT = Path(__file__).resolve().parent
# mlx-whisper decodes audio by running `ffmpeg` from PATH.
os.environ['PATH'] = str(bin_dir()) + os.pathsep + os.environ['PATH']
os.environ.setdefault('NUMBA_CACHE_DIR', str(models_dir().parent / '.numba-cache'))
import mlx_whisper

def timestamp(seconds):
    ms = round(seconds * 1000)
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--english', action='store_true', help='Explicit English decoding with limited temperature fallback.')
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error('Source file not found')
    args.output.mkdir(parents=True, exist_ok=False)
    print('Transcribing locally with Large v3...', flush=True)
    options = {'language': 'en', 'temperature': (0.0, 0.2, 0.4)} if args.english else {}
    result = mlx_whisper.transcribe(str(args.source),
        path_or_hf_repo=str(models_dir() / 'whisper-large-v3'),
        word_timestamps=True, verbose=False, condition_on_previous_text=False, **options)
    (args.output / 'transcript.json').write_text(json.dumps(result, ensure_ascii=False, indent=2))
    cues = []
    for segment in result['segments']:
        text = segment['text'].strip()
        if text and segment['end'] > segment['start']:
            cues.append(f"{len(cues)+1}\n{timestamp(segment['start'])} --> {timestamp(segment['end'])}\n{text}\n")
    (args.output / 'lyrics.srt').write_text('\n'.join(cues), encoding='utf-8')
    print(f'Wrote {len(cues)} draft phrases to {args.output}', flush=True)

if __name__ == '__main__':
    main()
