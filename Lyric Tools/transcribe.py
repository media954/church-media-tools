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
import sys
import types

import mlx_whisper


class Progress:
    """Stands in for mlx-whisper's tqdm bar: prints the share of the recording done
    as VFFRACTION lines for the Media Tools app (one line per 30-second window)."""
    def __init__(self, total=None, **_):
        self.total, self.done = total or 0, 0

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def update(self, n=1):
        self.done += n
        if self.total:
            print(f'VFFRACTION {min(1, self.done / self.total):.4f}', flush=True)


# mlx_whisper/transcribe.py does `import tqdm` and calls tqdm.tqdm(total=frames).
_module = sys.modules.get('mlx_whisper.transcribe')
if _module is not None and hasattr(_module, 'tqdm'):
    _module.tqdm = types.SimpleNamespace(tqdm=Progress)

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
