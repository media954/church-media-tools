"""Update the installed Media Tools app from GitHub.

The app is standalone, so an update rebuilds it: download the newest release
(a vX.Y.Z tag whose Mac build passed on GitHub), run that source's build_app.py with this app's Python runtime
and media tools, check the result, then swap it in after the app quits.
The running app is never touched until a verified replacement exists.
"""
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import threading
import urllib.error
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

import progress

REPO = 'media954/church-media-tools'
# A release is a vX.Y.Z tag made by scripts/release.py. Only a tag whose Mac build passed on GitHub is offered,
# and the update builds that tag's commit, never whatever main holds at the time.
TAGS_URL = f'https://api.github.com/repos/{REPO}/tags?per_page=100'
CHECKS_URL = f'https://api.github.com/repos/{REPO}/commits/{{sha}}/check-runs?check_name=build'
COMMIT_URL = f'https://api.github.com/repos/{REPO}/commits/{{sha}}'
ARCHIVE_URL = f'https://codeload.github.com/{REPO}/zip/{{sha}}'
VERSION_PATTERN = re.compile(r'\d+\.\d+\.\d+')
TAG_PATTERN = re.compile(r'v(\d+\.\d+\.\d+)')
# Newer releases looked at per check, newest first. GitHub allows 60 unauthenticated requests an hour.
MOST_CHECKED = 3
EXECUTABLE = 'MediaDownloader'
FAILED = 'swap-failed.txt'
# What stays in Application Support/updates between attempts: the last app's backup and the swap's own notes.
KEEP = ('previous', 'swap.log', FAILED)
DEV_REASON ='Updates work in the installed app, not the development launcher.'
TOOLS_MESSAGE = ("Install Apple's command line tools: open Terminal and run "
                 "xcode-select --install, then try again.")

# url -> (ETag, reply). GitHub answers an unchanged reply with 304, which doesn't count against the hourly limit.
_ETAGS = {}


def urlopen_json(url):
    headers = {'User-Agent': 'media-tools-updater', 'Accept': 'application/vnd.github+json'}
    cached = _ETAGS.get(url)
    if cached:
        headers['If-None-Match'] = cached[0]
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=15) as response:
            data = json.load(response)
            etag = response.headers.get('ETag')
    except urllib.error.HTTPError as error:
        if error.code == 304 and cached:
            return cached[1]
        raise
    if etag:
        _ETAGS[url] = (etag, data)
    return data


def clean_version(text):
    """'1.8.1' from a VERSION file's text, or None when it isn't a release number."""
    text = str(text or '').strip()
    return text if VERSION_PATTERN.fullmatch(text) else None


def label(info):
    """How a build is named on screen: its release number, else its commit for older builds."""
    if info.get('version'):
        return info['version']
    sha = info.get('commit') or info.get('sha')
    return sha[:7] if isinstance(sha, str) and sha else None


def app_bundle(root):
    root = Path(root)
    if root.name == 'tool' and root.parent.name == 'Resources' and root.parents[1].name == 'Contents':
        app = root.parents[2]
        if app.suffix == '.app':
            return app
    return None


def build_info(root):
    try:
        info = json.loads((Path(root) / 'build-info.json').read_text())
        return info if isinstance(info, dict) else {'commit': None}
    except (OSError, ValueError):
        return {'commit': None}


def version_key(text):
    return tuple(int(part) for part in text.split('.'))


def release_tags(fetch):
    """The vX.Y.Z tags on GitHub, newest version first: [{'version', 'sha'}]."""
    data = fetch(TAGS_URL)
    if isinstance(data, dict) and data.get('message'):
        raise ValueError(data['message'])
    if not isinstance(data, list):
        raise ValueError('unexpected reply')
    tags = []
    for tag in data:
        found = TAG_PATTERN.fullmatch(str(tag.get('name', ''))) if isinstance(tag, dict) else None
        sha = (tag.get('commit') or {}).get('sha') if found else None
        if isinstance(sha, str) and len(sha) == 40:
            tags.append({'version': found.group(1), 'sha': sha})
    return sorted(tags, key=lambda tag: version_key(tag['version']), reverse=True)


def build_state(sha, fetch):
    """'success' when GitHub's Mac build (the `build` job) passed on this commit, 'failed' when it only failed,
    else 'pending' (running, queued, or not started)."""
    data = fetch(CHECKS_URL.format(sha=sha))
    runs = data.get('check_runs') if isinstance(data, dict) else None
    if not isinstance(runs, list):
        raise ValueError(data.get('message') if isinstance(data, dict) and data.get('message') else 'unexpected reply')
    runs = [run for run in runs if isinstance(run, dict) and run.get('name') == 'build'
            and (run.get('app') or {}).get('slug') == 'github-actions']
    if any(run.get('status') == 'completed' and run.get('conclusion') == 'success' for run in runs):
        return 'success'
    if runs and all(run.get('status') == 'completed' for run in runs):
        return 'failed'
    return 'pending'


def describe(release, fetch):
    """A release as the page shows it: number, commit, date and the commit's title."""
    data = fetch(COMMIT_URL.format(sha=release['sha']))
    commit = data['commit']
    return {'sha': release['sha'], 'short': release['sha'][:7], 'version': release['version'],
            'label': release['version'], 'date': commit['committer']['date'],
            'message': commit['message'].strip().splitlines()[0]}


def latest(info, fetch=urlopen_json):
    """The newest release newer than this build whose Mac build passed (None when there is none), and the
    number of a newer one still being checked, if any. Stops at the first green, so it asks GitHub little."""
    mine = info.get('version') if VERSION_PATTERN.fullmatch(str(info.get('version') or '')) else None
    try:
        newer_tags = [tag for tag in release_tags(fetch) if not mine or version_key(tag['version']) > version_key(mine)]
        waiting = None
        for tag in newer_tags[:MOST_CHECKED]:
            state = build_state(tag['sha'], fetch)
            if state == 'success':
                return describe(tag, fetch), waiting
            if state == 'pending' and waiting is None:
                waiting = tag['version']
        return None, waiting
    except (OSError, ValueError, KeyError, TypeError, IndexError, AttributeError) as error:
        detail = str(error) or error.__class__.__name__
        raise RuntimeError(f'Could not reach GitHub: {detail}') from error


def newer(info, newest):
    """Whether a release is newer than this build. Numbered builds compare numbers; older builds without one
    compare commits."""
    mine, theirs = info.get('version'), newest.get('version')
    if mine and theirs and VERSION_PATTERN.fullmatch(mine) and VERSION_PATTERN.fullmatch(theirs):
        return version_key(theirs) > version_key(mine)
    return info.get('commit') != newest['sha']


def this_build(info, waiting):
    """The page's 'latest' when nothing newer has passed its checks: this build, with a note when a newer
    release is still being checked."""
    commit = info.get('commit') if isinstance(info.get('commit'), str) else None
    return {'sha': commit, 'short': commit[:7] if commit else None, 'version': info.get('version'),
            'label': label(info) or 'Unknown', 'date': info.get('built'),
            'message': f'Version {waiting} is still being checked.' if waiting else ''}


def check(root, fetch=urlopen_json, storage=None):
    bundle = app_bundle(root)
    info = build_info(root)
    current = label(info) or ('Development' if bundle is None else 'Unknown')
    failure = last_failure(storage)
    # An offline or failed check raises here, and the saved failure waits for the next check.
    found, waiting = latest(info, fetch)
    if failure:
        clear_failure(storage)
    available = found is not None and newer(info, found)
    return {'current': current, 'latest': found if available else this_build(info, waiting),
            'available': available, 'waiting': waiting,
            'can_update': bundle is not None, 'reason': '' if bundle else DEV_REASON,
            'last_error': failure}


def last_failure(storage):
    """Why the last swap put the old app back. Reading leaves the marker: it is cleared only once a
    successful check has delivered it (clear_failure), or when a new update attempt starts."""
    if storage is None:
        return ''
    marker = Path(storage) / 'updates' / FAILED
    try:
        text = marker.read_text(errors='replace').strip()
    except OSError:
        return ''
    return 'The last update could not be installed, so the previous version was kept. ' + text[-500:]


def clear_failure(storage):
    if storage is None:
        return
    try:
        (Path(storage) / 'updates' / FAILED).unlink(missing_ok=True)
    except OSError:
        pass


_CHECK_LOCK = threading.Lock()
_check_flight = None   # the check on its way: {'done': Event, 'result' or 'error'}


def shared_check(root, storage=None, fetch=urlopen_json, wait=60):
    """check(), but checks asked for at the same time share one: the app's quiet check and Check for updates
    never ask GitHub twice at once, and every caller gets the same answer (a failed install's report included).
    Checks run one after another, so a slow or failed reply can't land after a newer one."""
    global _check_flight
    with _CHECK_LOCK:
        flight = _check_flight
        leader = flight is None
        if leader:
            flight = _check_flight = {'done': threading.Event()}
    if not leader:
        if not flight['done'].wait(wait):
            raise RuntimeError('Could not reach GitHub: the check took too long. Try again in a moment.')
        if 'error' in flight:
            raise flight['error']
        return flight['result']
    try:
        flight['result'] = check(root, fetch, storage)
        return flight['result']
    except BaseException as error:
        flight['error'] = error
        raise
    finally:
        with _CHECK_LOCK:
            _check_flight = None
        flight['done'].set()


def safe_extract(zip_path, dest):
    dest = Path(dest)
    with zipfile.ZipFile(zip_path) as archive:
        names = archive.namelist()
        tops = set()
        for name in names:
            parts = PurePosixPath(name).parts
            if (not parts or name.startswith(('/', '\\')) or '..' in parts
                    or ':' in parts[0] or '\\' in name):
                raise ValueError('Unsafe path in update archive')
            tops.add(parts[0])
        if len(tops) != 1:
            raise ValueError('Unexpected layout in update archive')
        archive.extractall(dest)
    return dest / tops.pop()


def download(job, url, target):
    request = urllib.request.Request(url, headers={'User-Agent': 'media-tools-updater'})
    try:
        with urllib.request.urlopen(request, timeout=120) as response, open(target, 'wb') as out:
            total = int(response.headers.get('Content-Length') or 0)
            if total:
                job['expected'] = None  # measured from here on, not estimated
            received = 0
            while chunk := response.read(1 << 16):
                if job.get('cancel'):
                    raise InterruptedError('Cancelled')
                out.write(chunk)
                received += len(chunk)
                if total:
                    progress.fraction(job, received / total)
    except OSError as error:
        raise RuntimeError(f'Could not download the update: {error}') from error


def swap_script(pid, old_app, new_app, backup_dir):
    q = lambda path: shlex.quote(str(path))
    name = q(PurePosixPath(str(old_app)).name)
    work = PurePosixPath(str(new_app)).parent
    failed = q(work.parent / FAILED)
    return f'''#!/bin/zsh
# Media Tools update: wait for the app to quit, then put the new build in place.
old={q(old_app)}
new={q(new_app)}
backup={q(backup_dir)}
work={q(work)}
for i in {{1..75}}; do kill -0 {int(pid)} 2>/dev/null || break; sleep 0.2; done
# The user chose to keep the app open: change nothing. Restart can be pressed again.
kill -0 {int(pid)} 2>/dev/null && exit 0
# The last update's backup is kept until this one is safely in place.
rm -rf -- "$backup.old"
if [[ -e "$backup" ]] && ! error=$(mv -- "$backup" "$backup.old" 2>&1); then
  print -r -- "Could not set aside the last backup: $error" > {failed}
  open -- "$old"
  exit 1
fi
mkdir -p -- "$backup"
if ! error=$(mv -- "$old" "$backup/" 2>&1); then
  print -r -- "Could not move the current app: $error" > {failed}
  open -- "$old"
  exit 1
fi
if error=$(mv -- "$new" "$old" 2>&1); then
  rm -rf -- "$work" "$backup.old"
else
  rm -rf -- "$old"
  if ! undo=$(mv -- "$backup/"{name} "$old" 2>&1); then
    print -r -- "Could not put the new app in place: $error. Putting the previous version back also failed: $undo. It is in $backup." > {failed}
    open -- "$backup"
    exit 1
  fi
  print -r -- "Could not put the new app in place: $error" > {failed}
fi
open -- "$old"
'''


def verify(app, sha, version=None):
    tool = app / 'Contents' / 'Resources' / 'tool'
    for required in (app / 'Contents' / 'MacOS' / EXECUTABLE, tool / 'server.py', tool / 'index.html'):
        if not required.is_file():
            raise RuntimeError(f'The new build is incomplete (missing {required.name}).')
    info = build_info(tool)
    if info.get('commit') != sha or (version and info.get('version') != version):
        raise RuntimeError('The new build does not match the downloaded version.')
    result = subprocess.run(['codesign', '--verify', '--deep', '--strict', str(app)],
                            capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError('The new build failed its signature check: ' + result.stderr.strip())


def update(job, req, run, root, storage):
    bundle = app_bundle(root)
    if bundle is None:
        raise ValueError(DEV_REASON)
    # A new attempt replaces the last one's failure report.
    clear_failure(storage)
    progress.phase(job, 0, 3, 'Checking GitHub', expected=2)
    info = build_info(root)
    target, _ = latest(info)
    # Only a release newer than this one whose Mac build passed is installed.
    if target is None or not newer(info, target):
        raise ValueError('Media Tools is already up to date.')
    if not (os.access(bundle.parent, os.W_OK) and os.access(bundle, os.W_OK)):
        raise ValueError(f'Media Tools can’t replace itself in “{bundle.parent}”. Move the app to a folder '
                         'your account can change (or sign in as an administrator), then try again.')
    updates = Path(storage) / 'updates'
    work = updates / target['sha']
    clean_updates(updates)
    work.mkdir(parents=True)
    try:
        build_update(job, run, bundle, target, work)
    except BaseException:
        # A failed or cancelled update leaves nothing behind; the app is unchanged.
        shutil.rmtree(work, ignore_errors=True)
        raise
    job['result'] = {'ready': True, 'sha': target['short'], 'version': target['version'],
                     'label': target['label'], 'message': target['message']}
    job.update(stage='Complete', percent=100)


def clean_updates(updates):
    """Remove what earlier attempts left in updates/ (builds that were never swapped in, half-finished
    downloads). The last app's backup and the swap's log and failure note stay."""
    try:
        items = list(Path(updates).iterdir())
    except OSError:
        return
    for item in items:
        if item.name in KEEP:
            continue
        if item.is_dir() and not item.is_symlink():
            shutil.rmtree(item, ignore_errors=True)
        else:
            try:
                item.unlink()
            except OSError:
                pass


def build_update(job, run, bundle, target, work):
    updates = work.parent
    # Missing build tools are found before the download, not after it.
    progress.phase(job, 3, 4, 'Checking build tools', expected=2)
    if subprocess.run(['xcrun', '--find', 'swiftc'], capture_output=True).returncode:
        raise RuntimeError(TOOLS_MESSAGE)
    # GitHub doesn't always say how big the archive is; then the time estimate stands in.
    progress.phase(job, 4, 20, 'Downloading update', expected=8)
    archive = work / 'source.zip'
    download(job, ARCHIVE_URL.format(sha=target['sha']), archive)
    progress.phase(job, 20, 24, 'Unpacking', expected=2)
    source = safe_extract(archive, work / 'source')
    builder = source / 'Media Downloader' / 'build_app.py'
    if not builder.is_file():
        raise RuntimeError('The downloaded version has no build script.')
    new_app = work / bundle.name
    # The build can't report its own progress; it usually takes about a minute.
    progress.phase(job, 24, 94, 'Building the new app', expected=60)
    run(job, [sys.executable, str(builder), '--output', str(new_app), '--runtime-from', str(bundle),
              '--deps-from', str(bundle), '--commit', target['sha']], dict(os.environ))
    progress.phase(job, 94, 99.9, 'Checking the new app', expected=4)
    verify(new_app, target['sha'], target['version'])
    if job.get('cancel'):
        raise InterruptedError('Cancelled')
    script = work / 'swap.zsh'
    # The server's parent process is the app window; the swap waits for it to quit.
    script.write_text(swap_script(os.getppid(), bundle, new_app, updates / 'previous'))
    job['swap'] = str(script)


def launch_swap(script):
    script = Path(script)
    # The child keeps its own copy of the log's handle; ours is closed straight away.
    with open(script.parent.parent / 'swap.log', 'ab') as log:
        subprocess.Popen(['/bin/zsh', str(script)], stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                         start_new_session=True)
