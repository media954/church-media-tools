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
Premiere Importer/CHANGELOG.md for the panel. That each version is higher than the current one. That there are
no new, untracked files outside Premiere Importer/release/ and docs/claude-prompts/ (--include-new to publish
them: the repository is public). And that the tests pass (scripts/run_tests.py: every set for an app release,
--skip-downloader to leave out Media Downloader's Python tests; panel and core for a panel release, --all-tests
for every set; --skip-tests for none). Then:

  1. With a Media Tools version: VERSION gets it.
  2. With --panel: the version in captions-core.js, manifest.json and CSXS/manifest.xml; the package links in
     docs/premiere-styled-captions.md; build.py; the old packages in Premiere Importer/release/ swapped for the
     new ones; and this computer's installed CEP copy, if there is one, updated.
  3. Every change is staged (git add -A) and listed, checked for Windows line endings (CR) and for .command
     and .zsh scripts that lost their executable mode, and committed as "1.23.8: Title (panel 2.5.7)", or
     "Premiere panel 2.5.7: Title", with --body's text under it and the Co-Authored-By line.
  4. Pushed to origin main, unless --no-push. Then tagged v1.23.8 (and panel-2.5.7) and the tags pushed. The
     app's updater offers only a v tag whose Mac build passed on GitHub, and builds exactly that commit.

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
NOT_APP = ('Premiere Importer/', 'docs/', '.claude/', 'review/', 'scripts/release.py', 'scripts/run_tests.py')
NOT_APP_ROOT = re.compile(r'(CLAUDE(_[^/]*)?|AGENTS|README)\.md')
# New files a release may add without --include-new: the panel's packages and reports from the Mac.
NEW_OK = ('Premiere Importer/release/', 'docs/claude-prompts/')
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


def changed_paths():
    """Every changed or untracked path as (status, path), from git status -z: names are exact (never C-quoted),
    and a rename gives both its new and its old path."""
    out = subprocess.run(['git', 'status', '--porcelain', '-z', '--untracked-files=all'], cwd=ROOT,
                         capture_output=True)
    if out.returncode:
        fail('git status failed: ' + out.stderr.decode('utf-8', 'replace').strip())
    fields = [f.decode('utf-8', 'surrogateescape') for f in out.stdout.split(b'\0')]
    paths, i = [], 0
    while i < len(fields):
        entry = fields[i]
        i += 1
        if len(entry) < 4:
            continue
        status, path = entry[:2], entry[3:]
        paths.append((status, path))
        if 'R' in status or 'C' in status:
            paths.append((status, fields[i]))   # the path it was renamed (or copied) from
            i += 1
    return paths


def is_app(path):
    return not (path.startswith(NOT_APP) or NOT_APP_ROOT.fullmatch(path))


def higher(new, old):
    """Whether version new is above old: 1.10.0 is above 1.9.9."""
    return tuple(map(int, new.split('.'))) > tuple(map(int, old.split('.')))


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


def check_modes():
    """The .command and .zsh scripts must stay executable (100755), or the Mac won't run them."""
    out = subprocess.run(['git', 'ls-files', '-s', '-z', '--', '*.command', '*.zsh'], cwd=ROOT, capture_output=True)
    if out.returncode:
        fail('git ls-files failed: ' + out.stderr.decode('utf-8', 'replace').strip())
    bad = []
    for entry in out.stdout.split(b'\0'):
        if entry:
            info, _, name = entry.decode('utf-8', 'surrogateescape').partition('\t')
            if not info.startswith('100755'):
                bad.append(name)
    if bad:
        fail('these scripts aren\'t executable; run git update-index --chmod=+x on them:\n  ' + '\n  '.join(bad))


def tag_exists(tag):
    return subprocess.run(['git', 'rev-parse', '-q', '--verify', f'refs/tags/{tag}'], cwd=ROOT,
                          capture_output=True).returncode == 0


def main():
    ap = argparse.ArgumentParser(description='Release Media Tools (and the Premiere panel) in one go.')
    ap.add_argument('version', nargs='?', help='the new Media Tools version, as in VERSION (e.g. 1.23.8), when the app changed')
    ap.add_argument('--panel', help='the new Premiere panel version (e.g. 2.5.3), when the panel changed')
    ap.add_argument('--body', help='a text file with the commit message body (what changed and why)')
    ap.add_argument('--trailer', default=TRAILER, help='the attribution line that ends the commit message')
    ap.add_argument('--skip-tests', action='store_true')
    ap.add_argument('--all-tests', action='store_true', help='run every test set for a panel-only release too')
    ap.add_argument('--skip-downloader', action='store_true', help='leave out Media Downloader\'s Python tests')
    ap.add_argument('--include-new', action='store_true',
                    help='also publish new, untracked files outside Premiere Importer/release/ and docs/claude-prompts/')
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
        if not higher(version, current):
            fail(f'{version} isn\'t higher than VERSION ({current})')
        if tag_exists(f'v{version}'):
            fail(f'the tag v{version} already exists')
        title = heading(ROOT / 'CHANGELOG.md', version)
    old_panel = panel_version()
    if a.panel:
        if not higher(a.panel, old_panel):
            fail(f'{a.panel} isn\'t higher than the panel\'s version ({old_panel})')
        if tag_exists(f'panel-{a.panel}'):
            fail(f'the tag panel-{a.panel} already exists')
        panel_title = heading(PANEL_LOG, a.panel)
    changed = changed_paths()
    if not version:
        app = sorted({path for _, path in changed if is_app(path)})
        if app:
            fail('these change the app, so it needs a Media Tools version too:\n  ' + '\n  '.join(app))
    new = sorted(path for status, path in changed if status == '??' and not path.startswith(NEW_OK))
    if new and not a.include_new:
        fail('these new files would be published (the repository is public); delete them, add them to\n'
             '.gitignore, or pass --include-new:\n  ' + '\n  '.join(new))

    if not a.skip_tests:
        if version or a.all_tests:
            sets = ['panel', 'core', 'home', 'nav', 'connect', 'login', 'calendar', 'timeclock', 'provider']
            sets += [] if a.skip_downloader else ['downloader']
        else:
            sets = ['panel', 'core']
        if subprocess.run([sys.executable, str(ROOT / 'scripts' / 'run_tests.py'), *sets], cwd=ROOT).returncode:
            fail('tests failed; nothing was changed')

    if version:
        with open(ROOT / 'VERSION', 'w', encoding='utf-8', newline='') as f:
            f.write(version)
    if a.panel:
        bump_panel(old_panel, a.panel)
        build_panel(a.panel)

    git('add', '-A')
    print('Staged:\n  ' + '\n  '.join(f'{status} {path}' for status, path in changed_paths() if status != '??'))
    check_line_endings()
    check_modes()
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
    # Tagged once the commit is final (a rebase above gives it a new hash). The updater offers only v tags.
    tags = ([f'v{version}'] if version else []) + ([f'panel-{a.panel}'] if a.panel else [])
    for tag in tags:
        git('tag', '-a', tag, '-m', subject)
    if a.no_push:
        print(f'Committed and tagged {", ".join(tags)}; not pushed (--no-push). Push with: '
              f'git push origin main {" ".join(tags)}')
        return
    if subprocess.run(['git', 'push', '-q', 'origin', *tags], cwd=ROOT).returncode:
        fail(f'the commit is on GitHub but the tags aren\'t, so the app won\'t offer it yet. Push them with: '
             f'git push origin {" ".join(tags)}')
    print(f'Pushed the tags {", ".join(tags)}.')


if __name__ == '__main__':
    main()
