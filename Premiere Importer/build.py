"""Packages the Premiere plugin two ways from the same plugin folder:

    python "Premiere Importer/build.py"

  dist/Import Styled Captions <ver>.ccx         the UXP plugin (manifest.json at its root)
  dist/Import Styled Captions <ver> (CEP).zip   the CEP panel, the one that fills in the captions' text:
                                                 an "Import Styled Captions" folder (CSXS/manifest.xml,
                                                 host.jsx) plus install-mac.command and install-windows.ps1

The two caption templates must be in plugin/templates first; they can only be exported from Premiere
(see docs/premiere-styled-captions.md, "Making the caption templates"). The packages go to
Premiere Importer/dist/, which git ignores; the release copies go in Premiere Importer/release/.
"""
import json
import re
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLUGIN = HERE / 'plugin'
INSTALL = HERE / 'install'
TEMPLATES = ['White single-word.mogrt', 'Gold with black box.mogrt']   # the names in captions-core.js PRESETS
FOLDER = 'Import Styled Captions'


def plugin_files():
    return sorted(p for p in PLUGIN.rglob('*') if p.is_file() and p.name != '.DS_Store' and p.name != 'README.md')


def check():
    missing = [name for name in TEMPLATES if not (PLUGIN / 'templates' / name).is_file()]
    if missing:
        sys.exit('Not packaged: plugin/templates is missing ' + ' and '.join(missing)
                 + '. Export them from Premiere first (docs/premiere-styled-captions.md).')
    version = json.loads((PLUGIN / 'manifest.json').read_text(encoding='utf-8'))['version']
    cep = (PLUGIN / 'CSXS' / 'manifest.xml').read_text(encoding='utf-8')
    bundle = re.search(r'ExtensionBundleVersion="([^"]+)"', cep).group(1)
    if bundle != version:
        sys.exit(f'Not packaged: CSXS/manifest.xml says {bundle} but manifest.json says {version}.')
    return version


def add(package, path, name, executable=False):
    info = zipfile.ZipInfo.from_file(path, name)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3   # Unix, so the Mac keeps the permissions below
    info.external_attr = ((0o100755 if executable else 0o100644) << 16)
    data = path.read_bytes()
    if executable:
        data = data.replace(b'\r\n', b'\n')   # zsh can't run a script with Windows line endings
    package.writestr(info, data)


def build():
    version = check()
    out = HERE / 'dist'
    out.mkdir(exist_ok=True)
    files = plugin_files()
    ccx = out / f'Import Styled Captions {version}.ccx'
    with zipfile.ZipFile(ccx, 'w', zipfile.ZIP_DEFLATED) as package:
        for path in files:
            package.write(path, path.relative_to(PLUGIN).as_posix())
    cep = out / f'Import Styled Captions {version} (CEP).zip'
    with zipfile.ZipFile(cep, 'w', zipfile.ZIP_DEFLATED) as package:
        for path in files:
            add(package, path, f'{FOLDER}/{path.relative_to(PLUGIN).as_posix()}')
        add(package, INSTALL / 'install-mac.command', 'install-mac.command', executable=True)
        add(package, INSTALL / 'install-windows.ps1', 'install-windows.ps1')
    print(f'Packaged {len(files)} files: {ccx}')
    print(f'Packaged {len(files)} files + 2 install scripts: {cep}')
    return ccx, cep


if __name__ == '__main__':
    build()
