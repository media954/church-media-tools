"""scripts/release.py's checks, on a throwaway git repository (nothing is pushed)."""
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


class VersionTests(unittest.TestCase):
    def test_only_a_higher_version_is_a_release(self):
        self.assertTrue(release.higher('1.10.0', '1.9.9'))
        self.assertTrue(release.higher('1.39.5', '1.39.4'))
        self.assertTrue(release.higher('2.0.0', '1.39.40'))
        self.assertFalse(release.higher('1.39.4', '1.39.4'))
        self.assertFalse(release.higher('1.4.0', '1.39.4'), 'a typo that goes backwards')
        self.assertFalse(release.higher('1.39.5', '1.39.40'))

    def test_root_notes_are_not_app_files(self):
        for path in ('README.md', 'AGENTS.md', 'CLAUDE.md', 'CLAUDE_NOTES.md', 'docs/a.md', 'review/notes/R.md',
                     'Premiere Importer/plugin/main.js', 'scripts/release.py'):
            self.assertFalse(release.is_app(path), path)
        for path in ('VERSION', 'Media Downloader/server.py', 'Media Downloader/README.md', 'scripts/fetch_models.py'):
            self.assertTrue(release.is_app(path), path)


@unittest.skipUnless(shutil.which('git'), 'needs git')
class ReleaseChecks(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for args in (['init', '-q'], ['config', 'core.autocrlf', 'false'], ['config', 'user.email', 't@example.invalid'],
                     ['config', 'user.name', 'Test'], ['config', 'commit.gpgsign', 'false']):
            subprocess.run(['git', *args], cwd=self.root, check=True)
        (self.root / 'VERSION').write_text('1.39.4')
        (self.root / 'CHANGELOG.md').write_text('## 1.40.0: Tags\n\n## 1.39.4: Old\n')
        (self.root / 'Media Downloader').mkdir()
        (self.root / 'Media Downloader' / 'server.py').write_text('x\n')
        subprocess.run(['git', 'add', '-A'], cwd=self.root, check=True)
        subprocess.run(['git', 'commit', '-q', '-m', 'start'], cwd=self.root, check=True)
        for p in (patch.object(release, 'ROOT', self.root), patch.object(release, 'panel_version', lambda: '2.6.0')):
            p.start()
            self.addCleanup(p.stop)

    def main(self, *args):
        with patch.object(sys, 'argv', ['release.py', *args]), \
                patch.object(release.subprocess, 'run', wraps=subprocess.run) as run:
            with self.assertRaises(SystemExit) as caught:
                release.main()
        # Stopped before the tests, a commit or a push.
        self.assertFalse([c for c in run.call_args_list if 'commit' in c.args[0] or 'push' in c.args[0]
                          or any('run_tests' in str(x) for x in c.args[0])])
        return str(caught.exception)

    def test_a_version_that_does_not_go_up_is_refused(self):
        for version in ('1.39.4', '1.39.3', '1.4.0'):
            self.assertIn("isn't higher than VERSION (1.39.4)", self.main(version))
        self.assertIn("isn't higher than the panel's version (2.6.0)", self.main('--panel', '2.5.9'))

    def test_an_existing_tag_is_refused(self):
        subprocess.run(['git', 'tag', 'v1.40.0'], cwd=self.root, check=True)
        self.assertIn('v1.40.0 already exists', self.main('1.40.0'))

    def test_new_untracked_files_are_refused(self):
        (self.root / 'scratch notes.txt').write_text('private\n')
        (self.root / 'docs' / 'claude-prompts').mkdir(parents=True)
        (self.root / 'docs' / 'claude-prompts' / 'report.md').write_text('ok\n')
        message = self.main('1.40.0')
        self.assertIn('scratch notes.txt', message)
        self.assertNotIn('report.md', message)

    def test_renames_give_both_paths(self):
        (self.root / 'docs moved').mkdir()
        subprocess.run(['git', 'mv', 'Media Downloader/server.py', 'docs moved/server ä.py'], cwd=self.root, check=True)
        (self.root / 'new file.txt').write_text('x\n')
        changed = release.changed_paths()
        self.assertIn(('R ', 'docs moved/server ä.py'), changed)
        self.assertIn(('R ', 'Media Downloader/server.py'), changed)
        self.assertIn(('??', 'new file.txt'), changed)

    def test_a_panel_release_that_moves_an_app_file_is_refused(self):
        (self.root / 'docs').mkdir()
        subprocess.run(['git', 'mv', 'Media Downloader/server.py', 'docs/server.py'], cwd=self.root, check=True)
        self.assertIn('Media Downloader/server.py', self.main('--panel', '2.6.1'))

    def test_scripts_must_stay_executable(self):
        (self.root / 'Run.command').write_text('#!/bin/zsh\n')
        subprocess.run(['git', 'add', 'Run.command'], cwd=self.root, check=True)
        subprocess.run(['git', 'update-index', '--chmod=-x', 'Run.command'], cwd=self.root, check=True)
        with self.assertRaises(SystemExit) as caught:
            release.check_modes()
        self.assertIn('Run.command', str(caught.exception))
        subprocess.run(['git', 'update-index', '--chmod=+x', 'Run.command'], cwd=self.root, check=True)
        release.check_modes()

    def test_the_repository_scripts_are_executable(self):
        with patch.object(release, 'ROOT', Path(__file__).resolve().parent.parent):
            release.check_modes()


if __name__ == '__main__':
    unittest.main()
