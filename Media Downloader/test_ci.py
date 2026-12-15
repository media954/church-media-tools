"""The GitHub Mac build compiles the same Swift files, frameworks and target as build_app.py."""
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


if __name__ == '__main__':
    unittest.main()
