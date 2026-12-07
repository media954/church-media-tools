"""Where the lyric workflow finds its tools and writes its output.

The Media Tools app sets the VF_LYRICS_* variables so the heavy Python
environment and models live outside the app bundle. Without them, the
repository layout used by Prepare Lyrics.command applies.
"""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def _setting(name, default):
    value = os.environ.get(name)
    return Path(value) if value else default


def models_dir():
    return _setting('VF_LYRICS_MODELS', ROOT / 'models')


def bin_dir():
    return _setting('VF_LYRICS_BIN', ROOT / '.venv' / 'bin')


def ffmpeg():
    return bin_dir() / 'ffmpeg'


def output_root():
    return _setting('VF_LYRICS_OUTPUT', ROOT / 'Transcripts')
