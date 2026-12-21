"""Runs the project's tests from one command and prints a short result for each set.

    python scripts/run_tests.py            panel and core (the Premiere plugin's browser tests)
    python scripts/run_tests.py panel      just one set: panel, core, home, nav, connect, login, calendar, timeclock, provider or downloader
    python scripts/run_tests.py all        every set: the panel's, Home's (Media Downloader/test) and Media Downloader's Python tests

The downloader set also runs pyflakes over every Python file (python -m pip install pyflakes).

The Premiere tests are web pages (Premiere Importer/test/*.test.html) run against a pretend Premiere. This
serves the repository on 127.0.0.1, opens each page in headless Edge or Chrome and reads the result the page
writes into its summary line. Media Downloader's tests are unittest files run with this Python.

These are mocks: a pass here says nothing about how Premiere itself behaves. Exit code 0 only when every set
that ran passed.
"""
import functools
import html
import http.server
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = {
    'core': 'Premiere%20Importer/test/core.test.html',
    'panel': 'Premiere%20Importer/test/panel.test.html',
    'home': 'Media%20Downloader/test/home.test.html',
    'nav': 'Media%20Downloader/test/nav.test.html',
    'connect': 'Media%20Downloader/test/connect.test.html',
    'login': 'Media%20Downloader/test/login.test.html',
    'calendar': 'Media%20Downloader/test/calendar.test.html',
    'timeclock': 'Media%20Downloader/test/timeclock.test.html',
    'provider': 'Media%20Downloader/test/provider.test.html',
}
BROWSERS = [
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
]


def answers(exe):
    """A browser that really renders headless. Edge mid-update (two versions side by side) exits 0 and prints
    nothing, which would otherwise fail every suite with "the page didn't finish"."""
    profile = tempfile.mkdtemp(prefix='mt-probe-')
    try:
        out = subprocess.run([exe, '--headless=new', '--disable-gpu', '--no-first-run', f'--user-data-dir={profile}',
                              '--dump-dom', 'data:text/html,<p id=probe>ok</p>'], capture_output=True, timeout=60)
        return b'id="probe"' in out.stdout
    except (OSError, subprocess.TimeoutExpired):
        return False
    finally:
        shutil.rmtree(profile, ignore_errors=True)


def browser():
    found = [p for p in BROWSERS if os.path.exists(p)]
    found += [w for w in (shutil.which(n) for n in ('msedge', 'google-chrome', 'chromium', 'chrome')) if w]
    for path in dict.fromkeys(found):
        if answers(path):
            return path
        print(f'Skipping {path}: it renders nothing headless (often a browser update waiting for a restart).')
    sys.exit('No Edge or Chrome found that can run the browser tests.')


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


def serve():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def run_page(exe, port, name, budget_ms):
    url = f'http://127.0.0.1:{port}/{PAGES[name]}?fresh={int(time.time() * 1000)}'
    profile = tempfile.mkdtemp(prefix='mt-tests-')
    try:
        out = subprocess.run([exe, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
                             # The pages fake reduced motion where a test needs it; the machine's own setting
                             # (GitHub's Mac runners have it on) mustn't switch every animation off.
                             '--force-prefers-no-reduced-motion',
                              f'--user-data-dir={profile}', f'--virtual-time-budget={budget_ms}', '--dump-dom', url],
                             capture_output=True, timeout=600)
    finally:
        shutil.rmtree(profile, ignore_errors=True)
    dom = out.stdout.decode('utf-8', 'replace')
    summary = re.search(r'id="summary"[^>]*>([^<]*)<', dom)
    text = html.unescape(summary.group(1)).strip() if summary else ''
    counts = re.match(r'(\d+) of (\d+) passed', text)
    failures = []
    for li in re.findall(r'<li class="fail">(.*?)</li>', dom, re.S):
        plain = html.unescape(re.sub(r'<[^>]+>', '\n', li))
        lines = [l.strip() for l in plain.splitlines() if l.strip()]
        failures.append('\n    '.join(lines[:6]))
    if not counts:
        return False, f'{name}: no result (the page didn\'t finish; summary was "{text or "missing"}")', failures
    passed, total = int(counts.group(1)), int(counts.group(2))
    return passed == total, f'{name}: {passed} of {total} passed', failures


def python_files():
    """The repository's Python files, tracked or new (not ignored, not the review notes)."""
    out = subprocess.run(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.py'],
                         cwd=ROOT, capture_output=True)
    names = [n.decode('utf-8', 'surrogateescape') for n in out.stdout.split(b'\0') if n]
    return [n for n in names if not n.startswith('review/') and (ROOT / n).is_file()]


def run_pyflakes():
    """Unused imports, undefined names and the like, in every Python file. Needs pyflakes (pip install pyflakes)."""
    out = subprocess.run([sys.executable, '-m', 'pyflakes', *python_files()], cwd=ROOT, capture_output=True,
                         text=True, encoding='utf-8')
    if 'No module named pyflakes' in out.stderr:
        return False, 'pyflakes: not installed (python -m pip install pyflakes)', []
    found = [l for l in (out.stdout + out.stderr).splitlines() if l.strip()]
    if out.returncode == 0:
        return True, 'pyflakes: clean', []
    return False, f'pyflakes: {len(found)} problem(s)', found


def run_downloader():
    env = dict(os.environ, PYTHONUTF8='1')
    out = subprocess.run([sys.executable, '-m', 'unittest', 'discover', '-s', '.', '-p', 'test_*.py'],
                         cwd=ROOT / 'Media Downloader', capture_output=True, text=True, env=env, encoding='utf-8')
    tail = (out.stderr or out.stdout).strip().splitlines()
    ran = next((l for l in tail if l.startswith('Ran ')), 'Ran ? tests')
    last = tail[-1] if tail else ''
    ok = out.returncode == 0
    failures = [] if ok else ['\n    '.join(tail[-40:])]
    return ok, f'downloader: {ran}, {last}', failures


def main(argv):
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(encoding='utf-8')   # test names use curly quotes
    wanted = argv or ['panel', 'core']
    if wanted == ['all']:
        wanted = ['panel', 'core', 'home', 'nav', 'connect', 'login', 'calendar', 'timeclock', 'provider', 'downloader']
    unknown = [w for w in wanted if w not in PAGES and w != 'downloader']
    if unknown:
        sys.exit(f'Unknown test set: {", ".join(unknown)}. Use panel, core, home, nav, connect, login, calendar, timeclock, provider, downloader or all.')
    all_ok = True
    server = exe = None
    for name in wanted:
        if name == 'downloader':
            ok, line, failures = run_pyflakes()
            print(('PASS ' if ok else 'FAIL ') + line, flush=True)
            for f in failures:
                print('  - ' + f, flush=True)
            all_ok = all_ok and ok
            ok, line, failures = run_downloader()
        else:
            if server is None:
                server, exe = serve(), browser()
            ok, line, failures = run_page(exe, server.server_address[1], name, 30 * 60 * 1000)
        all_ok = all_ok and ok
        print(('PASS ' if ok else 'FAIL ') + line, flush=True)
        for f in failures:
            print('  - ' + f, flush=True)
    if server:
        server.shutdown()
    return 0 if all_ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
