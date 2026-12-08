"""Prepare Lyrics inside Media Tools: locations, readiness, and the two jobs.

The lyric scripts run in their own Python environment (mlx-whisper)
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

STAMP = '.requirements-sha256'
# Setups made for the previous requirements, which only added the retired Timing trial's packages
# (transformers); Original Whisper runs the same in them, so they stay Ready without an update.
COMPATIBLE_STAMPS = {'e52df17e09e15f5d593e87eb66a2575572e3a9f0b053bf9d03959f7f6890acfb'}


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


# Every file the lyric scripts load (the same list scripts/fetch_models.py downloads). Only Original
# Whisper is used now; an older setup's alignment model is left where it is, unused.
MODEL_FILES = {
    'whisper-large-v3': ('config.json', 'weights.npz'),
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
                'message': 'Captions need an Apple silicon Mac.'}
    missing = missing_parts(p)
    started = p['env'].exists() or p['models'].exists()
    if missing and not started:
        return {'state': 'needs-setup',
                'message': 'Transcribing on this Mac needs a one-time setup (about 3.5 GB download).'}
    if missing:
        return {'state': 'needs-repair',
                'message': 'Part of the captions setup is missing. Repair downloads only what is missing.',
                'details': 'Missing: ' + '; '.join(missing) + '.'}
    stamp = p['env'] / STAMP
    if not stamp.exists() and not p.get('bundled'):
        # A checkout set up by Setup Tools.command has no stamp; trust it as before.
        return {'state': 'ready', 'message': 'Ready.'}
    try:
        saved = stamp.read_text().strip()
        current = saved == requirements_hash(p) or saved in COMPATIBLE_STAMPS
    except OSError:
        current = False
    if not current:
        return {'state': 'needs-update',
                'message': 'This version needs an update to the captions setup.'}
    return {'state': 'ready', 'message': 'Ready.'}


def command(p, source, lead, extra=()):
    """Original Whisper (the only local mode). extra: further prepare_lyrics.py options."""
    path = Path(str(source))
    if not path.is_absolute() or not path.is_file():
        raise ValueError('Choose an existing recording.')
    try:
        lead = float(lead)
    except (TypeError, ValueError):
        raise ValueError('Show early by must be a number of seconds.') from None
    if not math.isfinite(lead) or not 0 <= lead <= 5:
        raise ValueError('Show early by must be between 0 and 5 seconds.')
    return [str(p['python']), str(p['scripts'] / 'prepare_lyrics.py'), str(path),
            '--lead', f'{lead:g}', *map(str, extra)]


def environment(p):
    env = dict(os.environ)
    env.update(VF_LYRICS_MODELS=str(p['models']), VF_LYRICS_BIN=str(p['bin']),
               VF_LYRICS_OUTPUT=str(p['output']),
               PATH=str(p['bin']) + os.pathsep + env.get('PATH', ''),
               PYTHONDONTWRITEBYTECODE='1')
    env.pop('PYTHONHOME', None)
    env.pop('PYTHONPATH', None)
    return env


def prepare(job, req, run, p, extra=()):
    # req may still carry 'mode' from an older page or saved choice; Original is the only mode now.
    if status(p, req.get('machine', 'arm64'))['state'] != 'ready':
        raise ValueError('Finish the captions setup first.')
    args = command(p, req.get('source'), req.get('lead', 0), extra)
    p['output'].mkdir(parents=True, exist_ok=True)
    # prepare_lyrics.py announces its own phases (VFPHASE) and reports transcription progress.
    progress.phase(job, 0, 2, 'Starting', expected=2)
    run(job, args, environment(p))
    if not job.get('result'):
        raise RuntimeError('Captions finished without a result. Check Details.')
    job.update(stage='Complete', percent=100)


GET_PIP = 'https://bootstrap.pypa.io/get-pip.py'


def succeeds(args):
    try:
        return subprocess.run([str(a) for a in args], capture_output=True, timeout=60,
                              env=clean_environment()).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def clean_environment():
    env = dict(os.environ)
    env.pop('PYTHONHOME', None)
    env.pop('PYTHONPATH', None)
    return env


def environment_works(python):
    return succeeds([python, '-m', 'pip', '--version'])


def python_runs(python):
    return succeeds([python, '-c', 'pass'])


def fetch(url, target):
    import urllib.request
    request = urllib.request.Request(url, headers={'User-Agent': 'media-tools-lyrics-setup'})
    try:
        with urllib.request.urlopen(request, timeout=120) as response, open(target, 'wb') as out:
            shutil.copyfileobj(response, out)
    except OSError as error:
        raise RuntimeError(f'Could not download the Python package installer: {error}') from error


def install_pip(job, run, p, base_python, env, download=fetch):
    """Put pip into the new environment without ensurepip.

    The Python bundled with the app can lack ensurepip, which `python -m venv` needs to add
    pip. Use the app's own pip to install pip into the environment when it can; otherwise
    use PyPA's official installer, get-pip.py.
    """
    if environment_works(base_python):
        try:
            run(job, [str(base_python), '-m', 'pip', '--python', str(p['python']), 'install',
                      '--disable-pip-version-check', 'pip'], env)
            if environment_works(p['python']):
                return
        except RuntimeError:
            pass
    installer = p['env'] / 'get-pip.py'
    try:
        download(GET_PIP, installer)
        run(job, [str(p['python']), str(installer), '--disable-pip-version-check'], env)
    finally:
        installer.unlink(missing_ok=True)
    if not environment_works(p['python']):
        raise RuntimeError('Python’s package installer (pip) could not be set up for captions.')


def setup(job, req, run, p, base_python):
    env = environment(p)
    progress.phase(job, 0, 4, 'Creating Python environment', expected=8)
    p['env'].parent.mkdir(parents=True, exist_ok=True)
    # The venv links to the app's Python, so moving the app or an interrupted
    # setup can leave it broken; rebuild it rather than reuse it.
    if p['env'].exists() and not python_runs(p['python']):
        shutil.rmtree(p['env'])
    if not p['env'].exists():
        # --without-pip: the bundled Python may not include ensurepip (see install_pip).
        run(job, [str(base_python), '-m', 'venv', '--without-pip', str(p['env'])], clean_environment())
    if not environment_works(p['python']):
        install_pip(job, run, p, base_python, env)
    # pip can't say how far along it is; a typical install takes two to three minutes.
    progress.phase(job, 4, 30, 'Installing caption packages', expected=150)
    run(job, [str(p['python']), '-m', 'pip', 'install', '--disable-pip-version-check',
              '-r', str(p['requirements'])], env)
    # fetch_models.py reports the bytes it has downloaded (VFFRACTION).
    progress.phase(job, 30, 99, 'Downloading the speech model (about 3 GB)')
    fetch = p['scripts'] / 'fetch_models.py'
    if not fetch.is_file():
        fetch = p['scripts'].parent / 'scripts' / 'fetch_models.py'
    run(job, [str(p['python']), str(fetch), str(p['models'])], env)
    p['env'].mkdir(parents=True, exist_ok=True)
    (p['env'] / STAMP).write_text(requirements_hash(p))
    job['result'] = {'setup': True}
    job.update(stage='Complete', percent=100)
