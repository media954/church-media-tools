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
import base64
import gzip
import io
import json
import re
import struct
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLUGIN = HERE / 'plugin'
INSTALL = HERE / 'install'
TEMPLATES = ['White single-word.mogrt', 'Gold with black box.mogrt']   # the names in captions-core.js PRESETS
FOLDER = 'Import Styled Captions'


MAGIC = 0x11223344   # a Premiere text record's marker (see plugin/mogrt-words.js)
MARKER = '@@MT_WORDS@@'


def record_strings(raw):
    """Every UTF-8 string a 4-byte offset in the text record points at."""
    found = set()
    for p in range(12, len(raw) - 3, 4):
        t = p + struct.unpack_from('<I', raw, p)[0]
        if 12 <= t and t + 4 <= len(raw):
            n = struct.unpack_from('<I', raw, t)[0]
            if 0 < n < 10000 and t + 4 + n < len(raw) and raw[t + 4 + n] == 0:
                try:
                    found.add(raw[t + 4:t + 4 + n].decode('utf-8'))
                except UnicodeDecodeError:
                    pass
    return found


def kit(path):
    """A template, prepared for plugin/mogrt-words.js: every file, the project split around its one text record,
    and definition.json with the sample words marked. The sample words are the ones both hold."""
    outer = zipfile.ZipFile(path)
    definition = outer.read('definition.json').decode('utf-8-sig')
    samples = [json.loads('"' + s + '"') for s in re.findall(r'"str"\s*:\s*"((?:[^"\\]|\\.)*)"', definition)]
    inner_zip = zipfile.ZipFile(io.BytesIO(outer.read('project.prgraphic')))
    out = {'files': []}
    inner = []
    for info in inner_zip.infolist():
        data = inner_zip.read(info.filename)
        if not info.filename.endswith('.prproj'):
            inner.append({'name': info.filename, 'b64': base64.b64encode(data).decode()})
            continue
        gz = data[:2] == b'\x1f\x8b'
        xml = (gzip.decompress(data) if gz else data).decode('utf-8')
        hits = []
        for m in re.finditer(r'<StartKeyframeValue[^>]*>([A-Za-z0-9+/=\s]{40,})</StartKeyframeValue>', xml):
            raw = base64.b64decode(re.sub(r'\s', '', m.group(1)))
            if len(raw) > 16 and struct.unpack_from('<I', raw, 8)[0] == MAGIC:
                words = [s for s in samples if s in record_strings(raw)]
                if words:
                    hits.append((m, raw, words[0]))
        if len(hits) != 1:
            sys.exit(f'Not packaged: {path.name} has {len(hits)} text records holding its sample words; it needs exactly one.')
        m, raw, old = hits[0]
        out.update(old=old, marker=MARKER, record=re.sub(r'\s', '', m.group(1)))
        inner.append({'name': info.filename, 'head': xml[:m.start(1)], 'tail': xml[m.end(1):], 'gz': gz})
    if 'old' not in out:
        sys.exit(f'Not packaged: {path.name} has no project file with a text record.')
    sample = '"str":"' + json.dumps(out['old'], ensure_ascii=False)[1:-1] + '"'
    if sample not in definition:
        sys.exit(f'Not packaged: {path.name}: definition.json does not hold its sample words as "str":"…".')
    for info in outer.infolist():
        if info.filename == 'project.prgraphic':
            out['files'].append({'name': info.filename, 'inner': inner})
        elif info.filename == 'definition.json':
            out['files'].append({'name': info.filename,
                                 'definition': definition.replace(sample, '"str":"' + MARKER + '"')})
        elif not info.filename.endswith('.mp4'):   # the video preview isn't needed to place a caption
            out['files'].append({'name': info.filename, 'b64': base64.b64encode(outer.read(info.filename)).decode()})
    return out


def write_kits():
    """plugin/templates/kits.js: the two templates, ready for a copy per caption."""
    kits = {name: kit(PLUGIN / 'templates' / name) for name in TEMPLATES}
    text = ('/* Made by build.py from the .mogrt files beside it; do not edit. See mogrt-words.js. */\n'
            '(typeof self !== "undefined" ? self : this).MTTemplateKits = ' + json.dumps(kits, ensure_ascii=True) + ';\n')
    (PLUGIN / 'templates' / 'kits.js').write_text(text, encoding='ascii', newline='\n')
    return kits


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
    write_kits()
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
    if '--kits' in sys.argv:
        write_kits()
        print('Wrote plugin/templates/kits.js')
    else:
        build()
