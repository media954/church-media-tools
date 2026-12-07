"""Fetch the exact public model files used by the Mac lyric workflow.

Usage: fetch_models.py [models_dir]. Without an argument, the models go to
Lyric Tools/models next to this repository's scripts.
"""
import sys
from pathlib import Path
from huggingface_hub import snapshot_download

models = (Path(sys.argv[1]).expanduser() if len(sys.argv) > 1
          else Path(__file__).resolve().parents[1] / 'Lyric Tools' / 'models')
for directory, repo, revision, files in [
    ('whisper-large-v3', 'mlx-community/whisper-large-v3-mlx',
     '49e6aa286ad60c14352c404340ded53710378a11', ['config.json', 'weights.npz']),
    ('wav2vec2-base-960h', 'facebook/wav2vec2-base-960h',
     '22aad52d435eb6dbaf354bdad9b0da84ce7d6156',
     ['config.json', 'model.safetensors', 'vocab.json', 'preprocessor_config.json',
      'tokenizer_config.json', 'special_tokens_map.json']),
]:
    print(f'VFSTAGE Downloading {directory} model', flush=True)
    snapshot_download(repo_id=repo, revision=revision, allow_patterns=files,
                      local_dir=models / directory)
    for name in files:
        if not (models / directory / name).is_file():
            raise FileNotFoundError(f'Missing {directory}/{name}')
