"""Build a new, self-contained Media Tools.app at an explicit destination.

The in-app updater runs this script from freshly downloaded source with
--runtime-from and --deps-from pointing at the installed app, so the Python
runtime, FFmpeg, Node and yt-dlp carry over without Homebrew.
"""
import argparse
import datetime
import json
import os
import plistlib
import re
import shutil
import platform
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', required=True, type=Path, help='New .app bundle path')
runtimes = parser.add_mutually_exclusive_group(required=True)
runtimes.add_argument('--runtime-dir', type=Path, help='Relocatable standalone CPython 3.12 installation')
runtimes.add_argument('--runtime-from', type=Path, help='Existing Mac app with a bundled Python runtime')
parser.add_argument('--deps-from', type=Path,
                    help='Existing Mac app whose bin/ and vendor/ to reuse instead of this folder')
parser.add_argument('--commit', help='Source commit to record; defaults to the Git checkout HEAD')
args = parser.parse_args()
app = args.output.expanduser().resolve()
runtime = (args.runtime_dir.expanduser().resolve() if args.runtime_dir else
           args.runtime_from.expanduser().resolve()/'Contents'/'Resources'/'python')
if app.suffix != '.app' or app.exists():
    parser.error('Choose a new path ending in .app.')
if not (runtime/'bin'/'python3').is_file():
    parser.error('The source app does not have a bundled Python runtime.')

source = Path(__file__).resolve().parent
repo = source.parent
deps = (args.deps_from.expanduser().resolve()/'Contents'/'Resources'/'tool' if args.deps_from else source)
for name in ('bin', 'vendor'):
    if not (deps/name).is_dir():
        parser.error(f'{deps/name} is missing. Run downloader setup or choose another --deps-from app.')

resources = app/'Contents'/'Resources'
executables = app/'Contents'/'MacOS'
executables.mkdir(parents=True)
tool = resources/'tool'
tool.mkdir(parents=True)
for name in ('server.py', 'lyrics.py', 'updater.py', 'progress.py', 'engine.py', 'work_sources.py', 'timeclock.py', 'jibble_provider.py', 'index.html',
             'requirements.txt'):
    shutil.copy2(source/name, tool/name)
shutil.copytree(source/'assets', tool/'assets', ignore=shutil.ignore_patterns('__pycache__'))
for name in ('bin', 'vendor'):
    shutil.copytree(deps/name, tool/name, ignore=shutil.ignore_patterns('__pycache__'))

# yt-dlp changes often; reinstall when this version pins a different one.
if args.deps_from:
    old_requirements = deps/'requirements.txt'
    if not old_requirements.is_file() or old_requirements.read_bytes() != (source/'requirements.txt').read_bytes():
        shutil.rmtree(tool/'vendor')
        subprocess.run([str(runtime/'bin'/'python3'), '-m', 'pip', 'install', '--disable-pip-version-check',
                        '--target', str(tool/'vendor'), '-r', str(source/'requirements.txt')], check=True)

# Lyric scripts run in their own environment (set up from inside the app).
lyrics = tool/'lyrics'
lyrics.mkdir()
for path in (repo/'Lyric Tools').iterdir():
    if path.is_file() and (path.suffix in ('.py', '.jsx') or path.name == 'requirements.txt'):
        shutil.copy2(path, lyrics/path.name)
shutil.copy2(repo/'scripts'/'fetch_models.py', lyrics/'fetch_models.py')

commit = args.commit
if not commit:
    try:
        commit = subprocess.run(['git', '-C', str(repo), 'rev-parse', 'HEAD'], capture_output=True,
                                text=True, check=True).stdout.strip() or None
    except (OSError, subprocess.CalledProcessError):
        commit = None
# The release number from VERSION (1.8.1 and so on); shown in Settings and the update check.
version = (repo/'VERSION').read_text().strip() if (repo/'VERSION').is_file() else None
if version and not re.fullmatch(r'\d+\.\d+\.\d+', version):
    raise SystemExit(f'VERSION must look like 1.8.1, not {version!r}')
(tool/'build-info.json').write_text(json.dumps({
    'version': version,
    'commit': commit,
    'built': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
    'repository': 'media954/church-media-tools',
}, indent=2))

shutil.copytree(runtime, resources/'python', symlinks=True)
shutil.copy2(source/'AppIcon.icns', resources/'AppIcon.icns')
info = {
    'NSCalendarsUsageDescription':'Read VF task deadlines from the church calendar you choose.',
    'NSCalendarsFullAccessUsageDescription':'Read VF task deadlines from the church calendar you choose.',
    'CFBundleName':'Media Tools',
    'CFBundleDisplayName':'Media Tools',
    'CFBundleIdentifier':'ca.victoryfaith.media-downloader.redesign',
    'CFBundleVersion':version or '4',
    'CFBundleShortVersionString':version or '4.0',
    'CFBundleExecutable':'MediaDownloader',
    'CFBundlePackageType':'APPL',
    'LSMinimumSystemVersion':'13.0',
    'NSHighResolutionCapable':True,
    'NSAppTransportSecurity':{'NSAllowsLocalNetworking':True},
    'CFBundleIconFile':'AppIcon',
}
(app/'Contents'/'Info.plist').write_bytes(plistlib.dumps(info))
cache = app.parent/'.build-cache'
cache.mkdir(exist_ok=True)
env = dict(os.environ, CLANG_MODULE_CACHE_PATH=str(cache))
# App.swift has @main, so its files are parsed as a library (no top-level code).
subprocess.run(['swiftc','-parse-as-library','-target',platform.machine()+'-apple-macos13.0','-module-cache-path',str(cache),
                str(source/'App.swift'),str(source/'Chaser.swift'),'-o',str(executables/'MediaDownloader'),
                '-framework','Cocoa','-framework','WebKit','-framework','EventKit','-framework','ServiceManagement',
                '-framework','Security'],check=True,env=env)
subprocess.run(['codesign','--force','--deep','--sign','-',str(app)],check=True)
subprocess.run(['codesign','--verify','--deep','--strict',str(app)],check=True)
print(app)
