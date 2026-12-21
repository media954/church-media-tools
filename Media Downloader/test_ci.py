"""The GitHub Mac build compiles the same Swift files, frameworks and target as build_app.py, runs for every
release tag, and build_app.py copies every module the server imports."""
import ast
import re
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKFLOW = HERE.parent / '.github' / 'workflows' / 'mac-build.yml'


def frameworks(text):
    return set(re.findall(r"-framework['\s,]+'?(\w+)", text))


class MacBuildWorkflow(unittest.TestCase):
    def setUp(self):
        self.build = (HERE / 'build_app.py').read_text(encoding='utf-8')
        self.ci = WORKFLOW.read_text(encoding='utf-8')
        call = self.build[self.build.index("subprocess.run(['swiftc'"):]
        self.call = call[:call.index('check=True')]
        app = self.ci[self.ci.index('name: Compile the app'):]
        self.step = app[:app.index('- name:', 10)]

    def test_same_sources(self):
        sources = re.findall(r"source/'(\w+\.swift)'", self.call)
        self.assertEqual(sources, ['App.swift', 'Chaser.swift'])
        self.assertEqual(re.findall(r'(\w+\.swift)', self.step), sources)

    def test_same_frameworks(self):
        self.assertEqual(frameworks(self.step), frameworks(self.call))

    def test_same_target_and_mode(self):
        target = re.search(r"apple-macos[\d.]+", self.call).group(0)
        self.assertIn(target, self.step)
        self.assertIn('-parse-as-library', self.call)
        self.assertIn('-parse-as-library', self.step)

    def test_unsigned_and_no_secrets(self):
        self.assertNotIn('codesign', self.ci)
        self.assertNotIn('secrets.', self.ci)
        self.assertIn('contents: read', self.ci)

    def test_release_tags_are_checked_and_never_cancelled(self):
        # updater.py offers a vX.Y.Z tag only once the `build` check-run on its commit passed.
        self.assertIn('\n  build:\n', self.ci)
        self.assertRegex(self.ci, r"tags: \['v\*'\]")
        self.assertIn('cancel-in-progress: false', self.ci)
        for skipped in ("'!docs/**'", "'!review/**'", "'!.claude/**'", "'!**/*.md'", "'**/CHANGELOG.md'"):
            self.assertIn(skipped, self.ci)


def local_imports(path, local):
    names = set()
    for node in ast.walk(ast.parse(path.read_text(encoding='utf-8'))):
        if isinstance(node, ast.Import):
            names.update(alias.name.split('.')[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            names.add(node.module.split('.')[0])
    return {name for name in names if name in local}


class BuildCopyList(unittest.TestCase):
    def test_every_module_the_server_imports_is_copied(self):
        build = (HERE / 'build_app.py').read_text(encoding='utf-8')
        loop = build[build.index("for name in ('server.py'"):build.index("shutil.copytree(source/'assets'")]
        copied = set(re.findall(r"'([\w.-]+)'", loop))
        for name in copied:
            self.assertTrue((HERE / name).is_file(), f'build_app.py copies {name}, which is missing')
        # Lyric Tools' scripts are all copied (into tool/lyrics), and the server reaches some of them.
        lyric = {p.stem: p for p in (HERE.parent / 'Lyric Tools').glob('*.py')}
        local = {p.stem: p for p in HERE.glob('*.py') if not p.name.startswith('test_')}
        local.update({name: path for name, path in lyric.items() if name not in local})
        reached, todo = set(), ['server']
        while todo:
            name = todo.pop()
            if name not in reached:
                reached.add(name)
                todo.extend(local_imports(local[name], local))
        self.assertIn('caption_groups', reached)
        self.assertEqual(sorted(m + '.py' for m in reached if m + '.py' not in copied and m not in lyric), [],
                         'imported by the server but not copied into the app by build_app.py')


if __name__ == '__main__':
    unittest.main()
