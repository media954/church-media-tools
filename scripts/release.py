"""Does a whole release after the code and the changelog entry are written, in one command:

    python scripts/release.py --panel 2.5.7               the Premiere panel only: the app's VERSION stays
    python scripts/release.py 1.23.8                      Media Tools (the app) only
    python scripts/release.py 1.23.8 --panel 2.5.7        both
    python scripts/release.py --panel 2.5.7 --body notes.txt --no-push

The app and the panel are released apart: the app's updater offers an update only when VERSION goes up, so a
panel release must not raise it (the user didn't want the app updating for panel changes). If anything the app
uses changed, it refuses a panel-only release.

Before it does anything it checks the changelog heading is there (write the entry first: it's the one part that
needs thought): "## 1.23.8: Title" in CHANGELOG.md for the app, "## 2.5.7: Title" in
Premiere Importer/CHANGELOG.md for the panel. And that the tests pass (scripts/run_tests.py; --skip-tests to
leave them out, --all-tests to add Media Downloader's). Then:

  1. With a Media Tools version: VERSION gets it.
  2. With --panel: the version in captions-core.js, manifest.json and CSXS/manifest.xml; the package links in
     docs/premiere-styled-captions.md; build.py; the old packages in Premiere Importer/release/ swapped for the
     new ones; and this computer's installed CEP copy, if there is one, updated.
  3. Every change is staged (git add -A), checked for Windows line endings (CR), and committed as
     "1.23.8: Title (panel 2.5.7)", or "Premiere panel 2.5.7: Title", with --body's text under it and the
     Co-Authored-By line.
  4. Pushed to origin main, unless --no-push.

It stops at the first problem, before committing anything.
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PREMIERE = ROOT / 'Premiere Importer'
PANEL_LOG = PREMIERE / 'CHANGELOG.md'
# Paths the app doesn't use: changing only these is no reason to raise VERSION.
NOT_APP = ('Premiere Importer/', 'docs/', '.claude/', 'CLAUDE.md', 'scripts/release.py', 'scripts/run_tests.py')
PLUGIN = PREMIERE / 'plugin'
RELEASE = PREMIERE / 'release'
DIST = PREMIERE / 'dist'
DOC = ROOT / 'docs' / 'premiere-styled-captions.md'
CEP_ID = 'com.mediatools.styledcaptions.cep'
TRAILER = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'


def fail(message):
    sys.exit(f'release: {message}')


def git(*args, capture=False):
    out = subprocess.run(['git', *args], cwd=ROOT, capture_output=capture, text=True, encoding='utf-8')
    if out.returncode:
        fail(f'git {" ".join(args)} failed{": " + out.stderr.strip() if capture and out.stderr else ""}')
    return out.stdout if capture else ''


def panel_version():
    m = re.search(r'"version":\s*"([\d.]+)"', (PLUGIN / 'manifest.json').read_text(encoding='utf-8'))
    return m.group(1)


def replace_once(path, old, new):
    data = path.read_bytes()
    if data.count(old.encode()) < 1:
        fail(f'"{old}" isn\'t in {path.relative_to(ROOT)}')
    path.write_bytes(data.replace(old.encode(), new.encode()))


def bump_panel(old, new):
    replace_once(PLUGIN / 'captions-core.js', f"PLUGIN_VERSION = '{old}'", f"PLUGIN_VERSION = '{new}'")
    replace_once(PLUGIN / 'manifest.json', f'"version": "{old}"', f'"version": "{new}"')
    replace_once(PLUGIN / 'CSXS' / 'manifest.xml', f'Version="{old}"', f'Version="{new}"')
    # The doc's download links, above its history (which keeps the old numbers as they were).
    text = DOC.read_text(encoding='utf-8')
    head, sep, tail = text.partition('## Checked so far')
    head = head.replace(f'Import%20Styled%20Captions%20{old}', f'Import%20Styled%20Captions%20{new}')
    head = head.replace(f'Import Styled Captions {old}', f'Import Styled Captions {new}').replace(f'({old})', f'({new})')
    with open(DOC, 'w', encoding='utf-8', newline='\n') as f:
        f.write(head + sep + tail)


def build_panel(new):
    subprocess.run([sys.executable, str(PREMIERE / 'build.py')], cwd=ROOT, check=True)
    made = [DIST / f'Import Styled Captions {new}.ccx', DIST / f'Import Styled Captions {new} (CEP).zip']
    for f in made:
        if not f.exists():
            fail(f'build.py didn\'t make {f.name}')
    for old in list(RELEASE.iterdir()) if RELEASE.is_dir() else []:
        if old.suffix in ('.ccx', '.zip'):
            git('rm', '-q', '--ignore-unmatch', str(old.relative_to(ROOT)))
            if old.exists():
                old.unlink()
    RELEASE.mkdir(exist_ok=True)   # git rm takes the folder away with its last file
    for f in made:
        shutil.copy2(f, RELEASE / f.name)
    # This computer's installed CEP copy, if any, so Premiere here runs what was just released.
    bases = [os.environ.get('APPDATA', ''), str(Path.home() / 'Library' / 'Application Support')]
    for base in bases:
        target = Path(base) / 'Adobe' / 'CEP' / 'extensions' / CEP_ID if base else None
        if target and target.is_dir():
            shutil.copytree(PLUGIN, target, dirs_exist_ok=True)
            readme = target / 'templates' / 'README.md'
            if readme.exists():
                readme.unlink()
            print(f'Updated the installed CEP copy: {target}')


def staged_files():
    """The staged (added, changed or renamed) paths, exactly as git has them: NUL-separated, so names with
    spaces, quotes or accents are never C-quoted."""
    out = subprocess.run(['git', 'diff', '--cached', '--name-only', '-z', '--diff-filter=AMR'], cwd=ROOT,
                         capture_output=True)
    if out.returncode:
        fail('git diff --cached failed: ' + out.stderr.decode('utf-8', 'replace').strip())
    return [name.decode('utf-8', 'surrogateescape') for name in out.stdout.split(b'\0') if name]


def has_cr(data):
    """A text file with a CR. A file with a NUL byte is binary (packages, images, audio) and isn't checked."""
    return b'\0' not in data and b'\r' in data


def check_line_endings():
    bad = [n for n in staged_files() if has_cr((ROOT / n).read_bytes())]
    if bad:
        fail('these files have Windows line endings (CR); convert them to LF first:\n  ' + '\n  '.join(bad))


def main():
    ap = argparse.ArgumentParser(description='Release Media Tools (and the Premiere panel) in one go.')
    ap.add_argument('version', nargs='?', help='the new Media Tools version, as in VERSION (e.g. 1.23.8), when the app changed')
    ap.add_argument('--panel', help='the new Premiere panel version (e.g. 2.5.3), when the panel changed')
    ap.add_argument('--body', help='a text file with the commit message body (what changed and why)')
    ap.add_argument('--trailer', default=TRAILER, help='the attribution line that ends the commit message')
    ap.add_argument('--skip-tests', action='store_true')
    ap.add_argument('--all-tests', action='store_true', help='also run Media Downloader\'s Python tests')
    ap.add_argument('--no-push', action='store_true')
    a = ap.parse_args()

    version = a.version
    if not version and not a.panel:
        fail('give a Media Tools version, --panel, or both')
    for v in (version, a.panel):
        if v and not re.fullmatch(r'\d+\.\d+\.\d+', v):
            fail('versions look like 1.23.8')

    def heading(path, v):
        found = re.search(rf'^## {re.escape(v)}: (.+)$', path.read_text(encoding='utf-8'), re.M) if path.exists() else None
        if not found:
            fail(f'{path.relative_to(ROOT)} has no "## {v}: Title" heading yet. Write the entry first.')
        return found.group(1).strip()

    if version:
        current = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
        if version == current:
            fail(f'VERSION is already {current}')
        title = heading(ROOT / 'CHANGELOG.md', version)
    old_panel = panel_version()
    if a.panel:
        if a.panel == old_panel:
            fail(f'the panel is already {old_panel}')
        panel_title = heading(PANEL_LOG, a.panel)
    if not version:
        changed = git('status', '--porcelain', capture=True).splitlines()
        app = [line[3:].strip('"') for line in changed if not line[3:].strip('"').startswith(NOT_APP)]
        if app:
            fail('these change the app, so it needs a Media Tools version too:\n  ' + '\n  '.join(app))

    if not a.skip_tests:
        sets = ['panel', 'core'] + (['home', 'nav'] if a.version else []) + (['downloader'] if a.all_tests else [])
        if subprocess.run([sys.executable, str(ROOT / 'scripts' / 'run_tests.py'), *sets], cwd=ROOT).returncode:
            fail('tests failed; nothing was changed')

    if version:
        with open(ROOT / 'VERSION', 'w', encoding='utf-8', newline='') as f:
            f.write(version)
    if a.panel:
        bump_panel(old_panel, a.panel)
        build_panel(a.panel)

    git('add', '-A')
    check_line_endings()
    if version:
        subject = f'{version}: {title}' + (f' (panel {a.panel})' if a.panel and f'panel {a.panel}' not in title else '')
    else:
        subject = f'Premiere panel {a.panel}: {panel_title}'
    body = Path(a.body).read_text(encoding='utf-8').strip() if a.body else ''
    message = subject + ('\n\n' + body if body else '') + '\n\n' + a.trailer + '\n'
    subprocess.run(['git', 'commit', '-q', '-F', '-'], cwd=ROOT, input=message, text=True, encoding='utf-8', check=True)
    print(git('log', '--oneline', '-1', capture=True).strip())
    if not a.no_push:
        if subprocess.run(['git', 'push', '-q', 'origin', 'main'], cwd=ROOT).returncode:
            # Usually a new report from the Mac landed meanwhile: put this release on top of it and push again.
            print('The push was turned away; putting this release on top of what is on GitHub and pushing again.')
            # The release commit before the rebase: what GitHub had that it didn't is what came from the Mac.
            # (HEAD@{1} after a rebase is the rebase's own last step, so it never showed anything.)
            before = git('rev-parse', 'HEAD', capture=True).strip()
            git('pull', '-q', '--rebase', 'origin', 'main')
            git('push', '-q', 'origin', 'main')
            # HEAD^ is GitHub's newest commit, under the rebased release.
            new = git('log', '--oneline', f'{before}..HEAD^', '--', 'docs/claude-prompts', capture=True).strip()
            if new:
                print('New from GitHub (check with /mac-report):\n' + new)
        print('Pushed to origin main.')
    else:
        print('Committed; not pushed (--no-push).')


if __name__ == '__main__':
    main()
