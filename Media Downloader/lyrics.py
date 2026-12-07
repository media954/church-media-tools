"""Prepare Lyrics inside Media Tools: locations, readiness, and the two jobs.

The lyric scripts run in their own Python environment (mlx-whisper, torch)
so the app bundle stays small. In the app, that environment and the models
live in Application Support; from a repository checkout they stay in
Lyric Tools/ exactly as Prepare Lyrics.command expects.
"""
import hashlib
import math
import os
import shutil
import subprocess
from pathlib import Path

import progress

MODES = ('original', 'timing-trial')
STAMP = '.requirements-sha256'


def paths(root, storage, destination, bundled):
    root, storage, destination = Path(root), Path(storage), Path(destination)
    if bundled:
        scripts = root / 'lyrics'
        env = storage / 'lyrics' / 'venv'
        p = {'scripts': scripts, 'env': env, 'models': storage / 'lyrics' / 'models',
             'output': destination / 'Lyrics', 'bin': root / 'bin'}
    else:
        scripts = root.parent / 'Lyric Tools'
        env = scripts / '.venv'
        p = {'scripts': scripts, 'env': env, 'models': scripts / 'models',
             'output': scripts / 'Transcripts', 'bin': env / 'bin'}
    p['python'] = p['env'] / 'bin' / 'python'
    p['requirements'] = p['scripts'] / 'requirements.txt'
    p['bundled'] = bool(bundled)
    return p


def requirements_hash(p):
    return hashlib.sha256(Path(p['requirements']).read_bytes()).hexdigest()


# Every file the lyric scripts load (the same list scripts/fetch_models.py downloads).
MODEL_FILES = {
    'whisper-large-v3': ('config.json', 'weights.npz'),
    'wav2vec2-base-960h': ('config.json', 'model.safetensors', 'vocab.json',
                           'preprocessor_config.json', 'tokenizer_config.json',
                           'special_tokens_map.json'),
}


def missing_parts(p):
    """What a finished setup should have but doesn't, in words for the Lyrics page."""
    missing = []
    # The venv's python links to the app's Python; is_file() is False when that link broke
    # (for example after the app was moved or replaced).
    if not p['python'].is_file():
        missing.append('the Python environment')
    for folder, names in MODEL_FILES.items():
        gone = [n for n in names if not (p['models'] / folder / n).is_file()]
        if gone:
            missing.append(f'{folder} ({", ".join(gone)})')
    return missing


def status(p, machine):
    if machine != 'arm64':
        return {'state': 'unsupported',
                'message': 'Prepare Lyrics needs an Apple silicon Mac.'}
    missing = missing_parts(p)
    started = p['env'].exists() or p['models'].exists()
    if missing and not started:
        return {'state': 'needs-setup',
                'message': 'Lyrics need a one-time setup (about 4 GB download).'}
    if missing:
        return {'state': 'needs-repair',
                'message': 'Part of the lyrics setup is missing. Repair downloads only what is missing.',
                'details': 'Missing: ' + '; '.join(missing) + '.'}
    stamp = p['env'] / STAMP
    if not stamp.exists() and not p.get('bundled'):
        # A checkout set up by Setup Tools.command has no stamp; trust it as before.
        return {'state': 'ready', 'message': 'Ready.'}
    try:
        current = stamp.read_text().strip() == requirements_hash(p)
    except OSError:
        current = False
    if not current:
        return {'state': 'needs-update',
                'message': 'This version needs an update to the lyrics setup.'}
    return {'state': 'ready', 'message': 'Ready.'}


def command(p, source, mode, lead):
    path = Path(str(source))
    if not path.is_absolute() or not path.is_file():
        raise ValueError('Choose an existing recording.')
    if mode not in MODES:
        raise ValueError('Choose Original or Timing trial.')
    try:
        lead = float(lead)
    except (TypeError, ValueError):
        raise ValueError('Reading lead must be a number of seconds.') from None
    if not math.isfinite(lead) or not 0 <= lead <= 5:
        raise ValueError('Reading lead must be between 0 and 5 seconds.')
    return [str(p['python']), str(p['scripts'] / 'prepare_lyrics.py'), str(path),
            '--mode', mode, '--lead', f'{lead:g}']


def environment(p):
    env = dict(os.environ)
    env.update(VF_LYRICS_MODELS=str(p['models']), VF_LYRICS_BIN=str(p['bin']),
               VF_LYRICS_OUTPUT=str(p['output']),
               PATH=str(p['bin']) + os.pathsep + env.get('PATH', ''),
               PYTHONDONTWRITEBYTECODE='1')
    env.pop('PYTHONHOME', None)
    env.pop('PYTHONPATH', None)
    return env


def prepare(job, req, run, p):
    if status(p, req.get('machine', 'arm64'))['state'] != 'ready':
        raise ValueError('Finish the lyrics setup first.')
    args = command(p, req.get('source'), req.get('mode', 'original'), req.get('lead', 0.5))
    p['output'].mkdir(parents=True, exist_ok=True)
    # prepare_lyrics.py announces its own phases (VFPHASE) and reports transcription progress.
    progress.phase(job, 0, 2, 'Starting', expected=2)
    run(job, args, environment(p))
    if not job.get('result'):
        raise RuntimeError('Lyrics finished without a result. Check Details.')
    job.update(stage='Complete', percent=100)


def environment_works(python):
    try:
        return subprocess.run([str(python), '-m', 'pip', '--version'], capture_output=True,
                              timeout=60).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def setup(job, req, run, p, base_python):
    env = environment(p)
    progress.phase(job, 0, 4, 'Creating Python environment', expected=8)
    p['env'].parent.mkdir(parents=True, exist_ok=True)
    # The venv links to the app's Python, so moving the app or an interrupted
    # setup can leave it broken; rebuild it rather than reuse it.
    if p['env'].exists() and not environment_works(p['python']):
        shutil.rmtree(p['env'])
    if not p['env'].exists():
        run(job, [str(base_python), '-m', 'venv', str(p['env'])], dict(os.environ))
    # pip can't say how far along it is; a typical install takes two to three minutes.
    progress.phase(job, 4, 30, 'Installing lyrics packages', expected=150)
    run(job, [str(p['python']), '-m', 'pip', 'install', '--disable-pip-version-check',
              '-r', str(p['requirements'])], env)
    # fetch_models.py reports the bytes it has downloaded (VFFRACTION).
    progress.phase(job, 30, 99, 'Downloading models (about 3.5 GB)')
    fetch = p['scripts'] / 'fetch_models.py'
    if not fetch.is_file():
        fetch = p['scripts'].parent / 'scripts' / 'fetch_models.py'
    run(job, [str(p['python']), str(fetch), str(p['models'])], env)
    p['env'].mkdir(parents=True, exist_ok=True)
    (p['env'] / STAMP).write_text(requirements_hash(p))
    job['result'] = {'setup': True}
    job.update(stage='Complete', percent=100)
