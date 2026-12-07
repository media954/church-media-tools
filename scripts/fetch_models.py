"""Fetch the exact public model files used by the Mac lyric workflow.

Usage: fetch_models.py [models_dir]. Without an argument, the models go to
Lyric Tools/models next to this repository's scripts.
"""
import sys
import threading
from pathlib import Path
from huggingface_hub import HfApi, snapshot_download

models = (Path(sys.argv[1]).expanduser() if len(sys.argv) > 1
          else Path(__file__).resolve().parents[1] / 'Lyric Tools' / 'models')
MODELS = [
    ('whisper-large-v3', 'mlx-community/whisper-large-v3-mlx',
     '49e6aa286ad60c14352c404340ded53710378a11', ['config.json', 'weights.npz']),
    ('wav2vec2-base-960h', 'facebook/wav2vec2-base-960h',
     '22aad52d435eb6dbaf354bdad9b0da84ce7d6156',
     ['config.json', 'model.safetensors', 'vocab.json', 'preprocessor_config.json',
      'tokenizer_config.json', 'special_tokens_map.json']),
]


def expected_bytes():
    """Total size of every file to fetch, from the Hub's file list; 0 if it can't be read."""
    total = 0
    try:
        for _, repo, revision, files in MODELS:
            info = HfApi().model_info(repo, revision=revision, files_metadata=True)
            total += sum(s.size or 0 for s in info.siblings if s.rfilename in files)
    except Exception:
        return 0
    return total


def on_disk():
    # Finished files plus the partial ones huggingface_hub writes under .cache while downloading.
    return sum(p.stat().st_size for d, *_ in MODELS if (models / d).exists()
               for p in (models / d).rglob('*') if p.is_file())


def report(total, done):
    """Progress for the Media Tools app (VFFRACTION); harmless in Terminal."""
    while not done.wait(1):
        try:
            print(f'VFFRACTION {min(0.999, on_disk() / total):.4f}', flush=True)
        except OSError:
            pass


total = expected_bytes()
finished = threading.Event()
if total:
    threading.Thread(target=report, args=(total, finished), daemon=True).start()
try:
    for directory, repo, revision, files in MODELS:
        print(f'VFSTAGE Downloading {directory} model', flush=True)
        snapshot_download(repo_id=repo, revision=revision, allow_patterns=files,
                          local_dir=models / directory)
        for name in files:
            if not (models / directory / name).is_file():
                raise FileNotFoundError(f'Missing {directory}/{name}')
finally:
    finished.set()
print('VFFRACTION 1', flush=True)
