"""Keep the download engine (yt-dlp) current without rebuilding the app.

Sites change how they serve video, and yt-dlp ships fixes within days. The app
bundles one version in tool/vendor; newer versions are installed next to it in
Application Support (engine/<version>) and used instead, as long as they are
newer than the bundled one. Each install is checked before it is used, and the
previous version is kept so a bad release can be undone with one click.
"""
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import time
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

import progress

PYPI = 'https://pypi.org/pypi/yt-dlp/json'
WEEK = 7 * 24 * 3600


def version_key(version):
    """'2026.10.26' or '2026.10.26.1' → comparable tuple; unknown versions sort first."""
    return tuple(int(n) for n in re.findall(r'\d+', str(version or ''))) or (0,)


def bundled_version(vendor):
    try:
        text = (Path(vendor) / 'yt_dlp' / 'version.py').read_text()
    except OSError:
        return None
    match = re.search(r"__version__\s*=\s*['\"]([^'\"]+)", text)
    return match[1] if match else None


def state_path(storage):
    return Path(storage) / 'engine' / 'engine.json'


def read_state(storage):
    try:
        state = json.loads(state_path(storage).read_text())
        return state if isinstance(state, dict) else {}
    except (OSError, ValueError):
        return {}


def write_state(storage, state):
    path = state_path(storage)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(state))
    temp.replace(path)


def folder(storage, version):
    return Path(storage) / 'engine' / str(version)


def installed(storage, version):
    return bool(version) and (folder(storage, version) / 'yt_dlp' / '__init__.py').is_file()


def active(storage, vendor):
    """(version, where) of the engine downloads use: an installed update if newer than the bundled one."""
    bundled = bundled_version(vendor)
    chosen = read_state(storage).get('active')
    if installed(storage, chosen) and version_key(chosen) > version_key(bundled):
        return chosen, 'updated'
    return bundled, 'bundled'


def python_path(storage, vendor):
    """PYTHONPATH for yt-dlp: the updated engine first, the bundled packages behind it."""
    version, where = active(storage, vendor)
    paths = [str(folder(storage, version))] if where == 'updated' else []
    return os.pathsep.join(paths + [str(vendor)])


def status(storage, vendor):
    state = read_state(storage)
    version, where = active(storage, vendor)
    previous = state.get('previous')
    return {'version': version, 'source': where, 'bundled': bundled_version(vendor),
            'checked': state.get('checked'), 'latest': state.get('latest'),
            'error': state.get('error', ''),
            'previous': previous if installed(storage, previous) and where == 'updated' else None}


def urlopen_json(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'media-tools-engine'})
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)


def latest(fetch=urlopen_json):
    """Newest yt-dlp on PyPI with its universal wheel: {'version', 'url', 'sha256'}."""
    try:
        data = fetch(PYPI)
        version = data['info']['version']
        wheel = next(f for f in data['urls'] if f.get('packagetype') == 'bdist_wheel'
                     and f.get('filename', '').endswith('-py3-none-any.whl'))
        if not wheel['url'].startswith('https://'):
            raise ValueError('unexpected download address')
        return {'version': version, 'url': wheel['url'], 'sha256': wheel['digests']['sha256']}
    except (OSError, ValueError, KeyError, TypeError, StopIteration) as error:
        raise RuntimeError(f'Could not check for a newer download engine: {error or error.__class__.__name__}') from error


def check(storage, vendor, fetch=urlopen_json):
    newest = latest(fetch)
    state = read_state(storage)
    state.update(checked=time.time(), latest=newest['version'], error='')
    write_state(storage, state)
    current, _ = active(storage, vendor)
    return dict(status(storage, vendor), available=version_key(newest['version']) > version_key(current))


def due(storage):
    return time.time() - float(read_state(storage).get('checked') or 0) > WEEK


def download(url, target, job=None):
    request = urllib.request.Request(url, headers={'User-Agent': 'media-tools-engine'})
    try:
        with urllib.request.urlopen(request, timeout=60) as response, open(target, 'wb') as out:
            total = int(response.headers.get('Content-Length') or 0)
            received = 0
            while chunk := response.read(1 << 16):
                if job is not None and job.get('cancel'):
                    raise InterruptedError('Cancelled')
                out.write(chunk)
                received += len(chunk)
                if job is not None and total:
                    progress.fraction(job, received / total)
    except OSError as error:
        raise RuntimeError(f'Could not download the new download engine: {error}') from error


def extract(wheel, target):
    """Unpack only the yt_dlp package (and its metadata) from the wheel, refusing unsafe paths."""
    with zipfile.ZipFile(wheel) as archive:
        for name in archive.namelist():
            parts = PurePosixPath(name).parts
            if not parts or name.startswith('/') or '..' in parts or '\\' in name:
                raise RuntimeError('The download engine package has an unsafe layout.')
            if parts[0] == 'yt_dlp' or parts[0].startswith('yt_dlp-'):
                archive.extract(name, target)


def works(python, path, version):
    """Run the candidate once: it must start and report the version it claims to be."""
    env = dict(os.environ, PYTHONPATH=path)
    env.pop('PYTHONHOME', None)
    try:
        result = subprocess.run([str(python), '-m', 'yt_dlp', '--version'], capture_output=True,
                                text=True, timeout=60, env=env)
    except (OSError, subprocess.TimeoutExpired):
        return False
    # PyPI writes 2026.12.6 where yt-dlp prints 2026.12.06: compare the numbers, not the text.
    return result.returncode == 0 and version_key(result.stdout.strip()) == version_key(version)


def end_group(proc):
    """Kill a child and everything it started (its own process group), then wait for it."""
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except (AttributeError, OSError):   # no process groups (Windows), or it just ended
        try:
            proc.kill()
        except OSError:
            pass
    proc.wait()


def cancellable(job, args, env=None, timeout=60):
    """Run a short tool quietly; True if it succeeded. Cancel (job['cancel']) stops it within a moment and
    raises InterruptedError; a tool that takes longer than timeout seconds is stopped and counts as failed."""
    job = {} if job is None else job
    if job.get('cancel'):
        raise InterruptedError('Cancelled')
    try:
        proc = subprocess.Popen([str(a) for a in args], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, env=env, start_new_session=True)
    except OSError:
        return False
    deadline = time.monotonic() + timeout
    try:
        while True:
            try:
                return proc.wait(timeout=0.2) == 0
            except subprocess.TimeoutExpired:
                pass
            if job.get('cancel'):
                raise InterruptedError('Cancelled')
            if time.monotonic() > deadline:
                return False
    finally:
        if proc.poll() is None:
            end_group(proc)


def pip_install(python, target, version, vendor, job=None):
    """Install yt-dlp with its current helper packages, so new releases get what they need."""
    env = dict(os.environ)
    env.pop('PYTHONHOME', None)
    env.pop('PYTHONPATH', None)
    return cancellable(job, [python, '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--quiet',
                             '--target', target, f'yt-dlp[default]=={version}'], env, timeout=600)


def install(job, storage, vendor, python, fetch=urlopen_json, get=download, pip=pip_install, automatic=False):
    """Install the newest engine if it is newer than the one in use. Returns the status afterwards.

    automatic: the weekly background check, which leaves alone a version the user went back from.
    """
    progress.phase(job, 0, 5, 'Checking for a newer download engine', expected=2)
    newest = latest(fetch)
    current, _ = active(storage, vendor)
    state = read_state(storage)
    state.update(checked=time.time(), latest=newest['version'], error='')
    write_state(storage, state)
    if version_key(newest['version']) <= version_key(current) or (
            automatic and newest['version'] == state.get('skip')):
        job['result'] = dict(status(storage, vendor), installed=False)
        return job['result']
    version = newest['version']
    work = Path(storage) / 'engine' / f'.{version}.tmp'
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    try:
        # pip brings the helper packages a new release may need; if pip isn't available, the
        # yt-dlp package alone is unpacked from PyPI's wheel (checked against PyPI's hash) and
        # uses the helpers bundled with the app.
        progress.phase(job, 5, 80, 'Downloading the download engine', expected=25)
        if not pip(python, work, version, vendor, job):
            shutil.rmtree(work, ignore_errors=True)
            work.mkdir(parents=True)
            wheel = work.parent / f'.{version}.whl'
            try:
                progress.phase(job, 5, 80, 'Downloading the download engine')
                get(newest['url'], wheel, job)
                if hashlib.sha256(wheel.read_bytes()).hexdigest() != newest['sha256']:
                    raise RuntimeError('The downloaded engine did not match PyPI’s checksum.')
                extract(wheel, work)
            finally:
                wheel.unlink(missing_ok=True)
        if job.get('cancel'):
            raise InterruptedError('Cancelled')
        progress.phase(job, 80, 99.9, 'Checking the new download engine', expected=3)
        if not works(python, os.pathsep.join([str(work), str(vendor)]), version):
            raise RuntimeError(f'Download engine {version} did not start correctly, so the current one is kept.')
        target = folder(storage, version)
        shutil.rmtree(target, ignore_errors=True)
        work.rename(target)
    except BaseException as error:
        shutil.rmtree(work, ignore_errors=True)
        if not isinstance(error, InterruptedError):
            state['error'] = str(error)
            write_state(storage, state)
        raise
    previous = state.get('active') if installed(storage, state.get('active')) else None
    state.update(active=version, previous=previous, error='')
    state.pop('skip', None)
    write_state(storage, state)
    prune(storage, keep={version, previous})
    job['result'] = dict(status(storage, vendor), installed=True)
    return job['result']


def rollback(storage, vendor):
    """Go back to the previously installed engine (or the bundled one)."""
    state = read_state(storage)
    previous = state.get('previous')
    # The weekly check won't reinstall the version you went back from; a later release will.
    state.update(active=previous if installed(storage, previous) else None, previous=None, error='',
                 skip=state.get('active'))
    write_state(storage, state)
    return status(storage, vendor)


def prune(storage, keep):
    root = Path(storage) / 'engine'
    for item in root.iterdir():
        if item.is_dir() and not item.name.startswith('.') and item.name not in keep:
            shutil.rmtree(item, ignore_errors=True)
