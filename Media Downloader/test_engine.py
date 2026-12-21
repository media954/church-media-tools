import hashlib, io, os, sys, tempfile, threading, time, unittest, zipfile
from pathlib import Path
from unittest import mock

import engine


def wheel_bytes(version, extra=None):
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w') as archive:
        archive.writestr('yt_dlp/__init__.py', '')
        archive.writestr('yt_dlp/version.py', f"__version__ = '{version}'\n")
        archive.writestr(f'yt_dlp-{version}.dist-info/METADATA', 'Name: yt-dlp\n')
        archive.writestr('share/doc/readme.txt', 'not needed')
        for name in extra or []:
            archive.writestr(name, 'x')
    return data.getvalue()


class EngineTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.storage = self.root / 'storage'
        self.vendor = self.root / 'vendor'
        (self.vendor / 'yt_dlp').mkdir(parents=True)
        (self.vendor / 'yt_dlp' / 'version.py').write_text("__version__ = '2026.10.26'\n")

    def pypi(self, version, payload):
        digest = hashlib.sha256(payload).hexdigest()
        return lambda url: {'info': {'version': version}, 'urls': [
            {'packagetype': 'sdist', 'filename': 'yt_dlp.tar.gz', 'url': 'https://x/sdist', 'digests': {'sha256': '0'}},
            {'packagetype': 'bdist_wheel', 'filename': f'yt_dlp-{version}-py3-none-any.whl',
             'url': 'https://files.example/yt.whl', 'digests': {'sha256': digest}}]}

    def install(self, version, payload=None, pip=False, works=True, **kw):
        payload = payload or wheel_bytes(version)
        get = lambda url, target, job=None: Path(target).write_bytes(payload)
        with mock.patch.object(engine, 'works', return_value=works):
            return engine.install({}, self.storage, self.vendor, 'python', fetch=self.pypi(version, payload),
                                  get=get, pip=lambda *a: pip, **kw)

    def test_versions_compare_by_date(self):
        self.assertLess(engine.version_key('2026.10.26'), engine.version_key('2026.11.3'))
        self.assertLess(engine.version_key('2026.11.3'), engine.version_key('2026.11.3.1'))
        # PyPI drops the leading zero yt-dlp prints.
        self.assertEqual(engine.version_key('2026.12.06'), engine.version_key('2026.12.6'))
        self.assertEqual(engine.bundled_version(self.vendor), '2026.10.26')

    def test_bundled_engine_is_used_until_a_newer_one_is_installed(self):
        self.assertEqual(engine.active(self.storage, self.vendor), ('2026.10.26', 'bundled'))
        self.assertEqual(engine.python_path(self.storage, self.vendor), str(self.vendor))

    def test_installs_newer_engine_from_checked_wheel(self):
        result = self.install('2026.12.1')
        self.assertTrue(result['installed'])
        self.assertEqual(engine.active(self.storage, self.vendor), ('2026.12.1', 'updated'))
        path = engine.python_path(self.storage, self.vendor).split(os.pathsep)
        self.assertEqual(path, [str(self.storage / 'engine' / '2026.12.1'), str(self.vendor)])
        self.assertFalse((self.storage / 'engine' / '2026.12.1' / 'share').exists())

    def test_up_to_date_installs_nothing(self):
        self.assertFalse(self.install('2026.10.26')['installed'])
        self.assertFalse((self.storage / 'engine' / '2026.10.26').exists())

    def test_checksum_mismatch_keeps_current_engine(self):
        good = wheel_bytes('2026.12.1')
        get = lambda url, target, job=None: Path(target).write_bytes(good + b'tampered')
        with self.assertRaisesRegex(RuntimeError, 'checksum'):
            engine.install({}, self.storage, self.vendor, 'python', fetch=self.pypi('2026.12.1', good),
                           get=get, pip=lambda *a: False)
        self.assertEqual(engine.active(self.storage, self.vendor)[1], 'bundled')
        self.assertIn('checksum', engine.status(self.storage, self.vendor)['error'])

    def test_engine_that_does_not_start_is_not_used(self):
        with self.assertRaisesRegex(RuntimeError, 'did not start'):
            self.install('2026.12.1', works=False)
        self.assertEqual(engine.active(self.storage, self.vendor)[1], 'bundled')
        self.assertEqual([p.name for p in (self.storage / 'engine').iterdir() if p.is_dir()], [])

    def test_unsafe_wheel_is_refused(self):
        with self.assertRaisesRegex(RuntimeError, 'unsafe'):
            self.install('2026.12.1', payload=wheel_bytes('2026.12.1', ['../escape.py']))

    def test_rollback_and_weekly_check_skips_that_version(self):
        self.install('2026.12.1')
        self.install('2026.12.9')
        self.assertEqual(engine.status(self.storage, self.vendor)['previous'], '2026.12.1')
        engine.rollback(self.storage, self.vendor)
        self.assertEqual(engine.active(self.storage, self.vendor), ('2026.12.1', 'updated'))
        self.assertFalse(self.install('2026.12.9', automatic=True)['installed'])
        self.assertTrue(self.install('2026.12.9')['installed'])   # by hand it still installs

    def test_keeps_only_current_and_previous(self):
        for version in ('2026.11.1', '2026.11.2', '2026.11.3'):
            self.install(version)
        folders = sorted(p.name for p in (self.storage / 'engine').iterdir() if p.is_dir())
        self.assertEqual(folders, ['2026.11.2', '2026.11.3'])

    def test_the_pip_step_gets_the_job_so_cancel_reaches_it(self):
        seen = []
        job = {}

        def pip(python, target, version, vendor, given):
            seen.append(given)
            given['cancel'] = True
            raise InterruptedError('Cancelled')

        with self.assertRaises(InterruptedError):
            engine.install(job, self.storage, self.vendor, 'python', fetch=self.pypi('2026.12.1', b''), pip=pip)
        self.assertIs(seen[0], job)
        self.assertEqual(engine.status(self.storage, self.vendor)['error'], '', 'a cancel is not an error')
        self.assertEqual([p.name for p in (self.storage / 'engine').iterdir() if p.is_dir()], [])
        with mock.patch.object(engine, 'cancellable', return_value=True) as run:
            self.assertTrue(engine.pip_install('python', self.root / 'work', '2026.12.1', self.vendor, job))
        self.assertIs(run.call_args.args[0], job)
        self.assertEqual(run.call_args.kwargs['timeout'], 600)

    def test_cancel_stops_a_running_step_at_once(self):
        started = self.root / 'started'
        job = {}

        def cancel_when_started():
            while not started.exists(): time.sleep(0.01)
            job['cancel'] = True

        threading.Thread(target=cancel_when_started, daemon=True).start()
        began = time.monotonic()
        with self.assertRaises(InterruptedError):
            engine.cancellable(job, [sys.executable, '-c', 'import pathlib, sys, time; '
                                     'pathlib.Path(sys.argv[1]).write_text("x"); time.sleep(60)', started], timeout=120)
        self.assertLess(time.monotonic() - began, 30)

    def test_a_step_that_runs_too_long_fails(self):
        self.assertFalse(engine.cancellable({}, [sys.executable, '-c', 'import time; time.sleep(60)'], timeout=0.3))
        self.assertTrue(engine.cancellable(None, [sys.executable, '-c', 'pass']))
        self.assertFalse(engine.cancellable(None, [sys.executable, '-c', 'raise SystemExit(3)']))
        self.assertFalse(engine.cancellable(None, [str(self.root / 'missing-tool')]))

    def test_weekly_due(self):
        self.assertTrue(engine.due(self.storage))
        self.install('2026.10.26')
        self.assertFalse(engine.due(self.storage))


if __name__ == '__main__':
    unittest.main()
