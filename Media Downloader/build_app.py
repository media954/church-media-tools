"""Build a new, self-contained macOS bundle at an explicit destination."""
import argparse
import os
import plistlib
import shutil
import platform
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', required=True, type=Path, help='New .app bundle path')
runtimes = parser.add_mutually_exclusive_group(required=True)
runtimes.add_argument('--runtime-dir', type=Path, help='Relocatable standalone CPython 3.12 installation')
runtimes.add_argument('--runtime-from', type=Path, help='Existing Mac app with a bundled Python runtime')
args = parser.parse_args()
app = args.output.expanduser().resolve()
runtime = (args.runtime_dir.expanduser().resolve() if args.runtime_dir else
           args.runtime_from.expanduser().resolve()/'Contents'/'Resources'/'python')
if app.suffix != '.app' or app.exists():
    parser.error('Choose a new path ending in .app.')
if not (runtime/'bin'/'python3').is_file():
    parser.error('The source app does not have a bundled Python runtime.')

source = Path(__file__).resolve().parent
resources = app/'Contents'/'Resources'
executables = app/'Contents'/'MacOS'
executables.mkdir(parents=True)
tool = resources/'tool'
tool.mkdir(parents=True)
for name in ('server.py','index.html'):
    shutil.copy2(source/name, tool/name)
for name in ('bin','vendor','assets'):
    shutil.copytree(source/name, tool/name, ignore=shutil.ignore_patterns('__pycache__'))
shutil.copytree(runtime, resources/'python', symlinks=True)
shutil.copy2(source/'AppIcon.icns', resources/'AppIcon.icns')
info = {
    'CFBundleName':'Media Downloader',
    'CFBundleDisplayName':'Media Downloader',
    'CFBundleIdentifier':'ca.victoryfaith.media-downloader.redesign',
    'CFBundleVersion':'3',
    'CFBundleShortVersionString':'3.0',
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
subprocess.run(['swiftc','-target',platform.machine()+'-apple-macos13.0','-module-cache-path',str(cache),str(source/'App.swift'),'-o',str(executables/'MediaDownloader'),
                '-framework','Cocoa','-framework','WebKit'],check=True,env=env)
subprocess.run(['codesign','--force','--deep','--sign','-',str(app)],check=True)
subprocess.run(['codesign','--verify','--deep','--strict',str(app)],check=True)
print(app)
