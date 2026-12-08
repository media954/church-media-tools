"""Packages the Premiere plugin as an installable .ccx (a zip of the plugin folder, manifest at its root).

    python "Premiere Importer/build.py"

The two caption templates must be in plugin/templates first; they can only be exported from Premiere
(see docs/premiere-styled-captions.md, "Making the caption templates"). The package goes to
Premiere Importer/dist/, which git ignores: attach it to a GitHub release instead of committing it.
"""
import json
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLUGIN = HERE / 'plugin'
TEMPLATES = ['White single-word.mogrt', 'Gold with black box.mogrt']   # the names in captions-core.js PRESETS


def build():
    missing = [name for name in TEMPLATES if not (PLUGIN / 'templates' / name).is_file()]
    if missing:
        sys.exit('Not packaged: plugin/templates is missing ' + ' and '.join(missing)
                 + '. Export them from Premiere first (docs/premiere-styled-captions.md).')
    manifest = json.loads((PLUGIN / 'manifest.json').read_text(encoding='utf-8'))
    out = HERE / 'dist' / f"Import Styled Captions {manifest['version']}.ccx"
    out.parent.mkdir(exist_ok=True)
    files = sorted(p for p in PLUGIN.rglob('*') if p.is_file() and p.name != '.DS_Store' and p.name != 'README.md')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as package:
        for path in files:
            package.write(path, path.relative_to(PLUGIN).as_posix())
    print(f'Packaged {len(files)} files: {out}')
    return out


if __name__ == '__main__':
    build()
