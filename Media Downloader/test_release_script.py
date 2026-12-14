"""scripts/release.py's line-ending check, on a throwaway git repository (no commit, no push)."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'scripts'))
import release  # noqa: E402


@unittest.skipUnless(shutil.which('git'), 'needs git')
class LineEndingTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        subprocess.run(['git', 'init', '-q'], cwd=self.root, check=True)
        subprocess.run(['git', 'config', 'core.autocrlf', 'false'], cwd=self.root, check=True)
        subprocess.run(['git', 'config', 'core.quotepath', 'true'], cwd=self.root, check=True)
        p = patch.object(release, 'ROOT', self.root)
        p.start()
        self.addCleanup(p.stop)

    def stage(self, name, data):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        subprocess.run(['git', 'add', '--', name], cwd=self.root, check=True)

    def test_names_git_would_quote_are_read_exactly(self):
        names = ['Media Downloader/notes ä #1.md', 'docs/Café service.md', 'plain.txt']
        for name in names:
            self.stage(name, b'line\n')
        self.assertEqual(sorted(release.staged_files()), sorted(names))
        release.check_line_endings()   # all LF: passes

    def test_crlf_is_caught_and_binary_files_are_not(self):
        self.stage('docs/Café notes.md', b'one\r\ntwo\r\n')
        self.stage('Premiere Importer/release/panel.ccx', b'PK\x03\x04\x00\r\n')
        self.stage('art/logo.svg', b'<svg>\n</svg>\n')
        with self.assertRaises(SystemExit) as caught:
            release.check_line_endings()
        message = str(caught.exception)
        self.assertIn('docs/Café notes.md', message)
        self.assertNotIn('panel.ccx', message)
        self.assertNotIn('logo.svg', message)


if __name__ == '__main__':
    unittest.main()
