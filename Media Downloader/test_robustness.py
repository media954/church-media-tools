"""The local server under strain: long or odd tool output, a job polled while it changes, damaged files on
disk, a Premiere request left behind by a quit, and the list of finished jobs. Synthetic data, temporary
folders, no network."""
import io
import json
import os
import re
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import server


def handler(path, headers=None):
    h = object.__new__(server.Handler)
    h.headers = {'X-Token': server.TOKEN, **(headers or {})}
    h.path = path
    h.wfile = io.BytesIO()
    h.status = []
    h.send_response = h.status.append
    h.send_header = lambda *a: None
    h.end_headers = lambda: None
    return h


def get(path):
    h = handler(path)
    h.do_GET()
    body = h.wfile.getvalue().decode('utf-8')
    return h.status[0], (json.loads(body) if body.startswith(('{', '[')) else body)


class RunTests(unittest.TestCase):
    def run_script(self, job, script, *args):
        return server.run(job, [sys.executable, '-c', script, *args])

    def test_long_output_keeps_the_json_and_a_bounded_tail(self):
        script = ('import json\nfor i in range(5000): print("line", i)\n'
                  'print(json.dumps({"id": "abc", "title": "Sunday"}))\nprint("after")')
        out = self.run_script({}, script)
        self.assertEqual(server.read_info(out), {'id': 'abc', 'title': 'Sunday'})
        self.assertLessEqual(len(out.splitlines()), server.RUN_TAIL + 1)
        self.assertIn('line 4999', out)
        self.assertNotIn('line 0\n', out)

    def test_a_failure_reports_the_last_lines(self):
        script = 'import sys\nfor i in range(3000): print("step", i)\nsys.exit(3)'
        with self.assertRaises(RuntimeError) as caught:
            self.run_script({}, script)
        self.assertIn('step 2999', str(caught.exception))

    def test_output_that_is_not_utf8_never_stops_the_run(self):
        script = 'import sys\nsys.stdout.buffer.write(b"caf\\xe9 \\xff\\n"); sys.stdout.buffer.write("ok \\u2713\\n".encode())'
        out = self.run_script({}, script)
        self.assertIn('ok ✓', out)
        self.assertIn('�', out)

    def test_ffmpeg_progress_is_read_once_per_block(self):
        # -progress says the position as out_time_us, out_time_ms and out_time=HH:MM:SS. Only the first two count;
        # out_time= used to match the time= rule too.
        job = {'state': 'running', 'percent': 0.0, 'process_duration': 10.0}
        server.progress.phase(job, 0, 100)
        lines = ['out_time_us=2000000', 'out_time_ms=2000000', 'out_time=00:00:09.000000', 'progress=continue']
        server.run(job, [sys.executable, '-c', 'import sys\nfor l in sys.argv[1:]: print(l)', *lines])
        self.assertAlmostEqual(job['percent'], 20.0)

    def test_an_interrupted_run_stops_its_process(self):
        job = {}
        seen = {}

        def broken(job_, proc, keep_all):
            seen['proc'] = proc
            raise RuntimeError('reader failed')

        started = time.monotonic()
        with patch.object(server, 'follow', broken), self.assertRaisesRegex(RuntimeError, 'reader failed'):
            server.run(job, [sys.executable, '-c', 'import time; time.sleep(30)'])
        self.assertLess(time.monotonic() - started, 15)
        self.assertIsNotNone(seen['proc'].poll(), 'the child must be ended')
        self.assertNotIn('proc', job)


class JobPollingTests(unittest.TestCase):
    def setUp(self):
        p = patch.dict(server.JOBS, clear=True)
        p.start()
        self.addCleanup(p.stop)

    def test_polling_a_job_that_changes_meanwhile(self):
        job = {'state': 'running', 'percent': 1.0, 'items': [], 'proc': object()}
        server.JOBS['j'] = job
        stop = threading.Event()

        def busy():
            n = 0
            while not stop.is_set():
                n += 1
                job[f'k{n % 50}'] = n
                job.pop(f'k{(n + 25) % 50}', None)
                job['items'].append({'url': 'https://youtube.com/watch?v=x', 'state': 'waiting'})
                if len(job['items']) > 40: job['items'].clear()
                if job['items']: job['items'][-1][f'f{n % 7}'] = n

        worker = threading.Thread(target=busy)
        worker.start()
        try:
            for _ in range(300):
                data = json.loads(server.job_reply('j'))
                self.assertEqual(data['state'], 'running')
                self.assertNotIn('proc', data)
        finally:
            stop.set()
            worker.join()
        self.assertEqual(server.job_reply('missing'), '{}')
        code, data = get('/job?id=j')
        self.assertEqual((code, data['state']), (200, 'running'))

    def test_an_unexpected_failure_still_gets_an_answer(self):
        with patch.object(server, 'lyrics_state', side_effect=TypeError('broken state')):
            code, data = get('/lyrics/status')
        self.assertEqual((code, data), (500, {'error': 'broken state'}))

    def test_finished_jobs_are_pruned_running_and_watched_ones_kept(self):
        for n in range(70):
            server.JOBS[f'done-{n}'] = {'state': 'done', 'started': n, 'file': f'/x/{n}.mp4'}
        server.JOBS['running'] = {'state': 'running', 'started': -1}
        with patch.dict(server.HANDOFF_JOBS, {'/handoff/a': 'done-0'}, clear=True):
            server.prune_jobs()
        kept = set(server.JOBS)
        self.assertIn('running', kept)
        self.assertIn('done-0', kept, 'the Premiere watcher still reports on it')
        self.assertEqual(len([k for k in kept if k.startswith('done-')]), server.KEEP_FINISHED + 1)
        self.assertIn('done-69', kept)
        self.assertNotIn('done-10', kept)

    def test_start_job_prunes(self):
        for n in range(server.KEEP_FINISHED + 5):
            server.JOBS[f'old-{n}'] = {'state': 'error', 'started': n}
        with patch.object(server.threading, 'Thread'):
            key = server.start_job(server.metadata, {'url': 'https://youtube.com/watch?v=x'})['job']
        self.assertIn(key, server.JOBS)
        self.assertEqual(len(server.JOBS), server.KEEP_FINISHED + 1)


class DamagedFileTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for key, value in [('DASHBOARD', self.root / 'dashboard.json'), ('HISTORY', self.root / 'history.json'),
                           ('PREFERENCES', self.root / 'preferences.json'), ('OUTPUT', self.root)]:
            p = patch.object(server, key, value)
            p.start()
            self.addCleanup(p.stop)

    def test_a_damaged_planner_is_kept_aside_and_starts_fresh(self):
        for damaged in ('{not json', 'null', '[]', '7', '{"tasks": []}', '{"revision": "3"}',
                        '{"revision": 2, "tasks": {}}'):
            with self.subTest(damaged=damaged):
                server.DASHBOARD.write_text(damaged, encoding='utf-8')
                state = server.dashboard({})
                self.assertEqual((state['revision'], state['tasks'], state['services']), (0, [], []))
                kept = list(self.root.glob('dashboard.damaged-*.json'))
                self.assertEqual([p.read_text(encoding='utf-8') for p in kept], [damaged])
                for p in kept: p.unlink()
                # The next save works and writes a good file.
                saved = server.dashboard({**state, 'tasks': [{'title': 'Slides'}]})
                self.assertEqual(saved['revision'], 1)
                self.assertEqual(json.loads(server.DASHBOARD.read_text(encoding='utf-8'))['revision'], 1)
                server.DASHBOARD.unlink()

    def test_preferences_that_are_not_an_object_still_open_the_window(self):
        for damaged in ('[1, 2]', 'null', '"text"', '{broken'):
            with self.subTest(damaged=damaged):
                server.PREFERENCES.write_text(damaged)
                self.assertEqual(server.preferences(), {})
                code, page = get('/?token=' + server.TOKEN)
                self.assertEqual(code, 200)
                self.assertIn('"warmth": 50', page)

    def test_damaged_preferences_are_kept_aside_when_a_setting_is_saved(self):
        for damaged in ('{"destination": "/Volumes/X", "cookies": "chrome",', '[1, 2]', 'null', '"text"'):
            with self.subTest(damaged=damaged):
                server.PREFERENCES.write_text(damaged, encoding='utf-8')
                server.save_preferences({'level': True})
                self.assertEqual(json.loads(server.PREFERENCES.read_text(encoding='utf-8')), {'level': True})
                kept = list(self.root.glob('preferences.damaged-*.json'))
                self.assertEqual([p.read_text(encoding='utf-8') for p in kept], [damaged])
                for p in kept: p.unlink()
        # A good file is only updated, never set aside.
        server.save_preferences({'kind': 'mp3'})
        self.assertEqual(json.loads(server.PREFERENCES.read_text(encoding='utf-8')), {'level': True, 'kind': 'mp3'})
        self.assertFalse(list(self.root.glob('preferences.damaged-*.json')))

    def test_atomic_writes_leave_no_temporary_file(self):
        server.save_preferences({'kind': 'mp3'})
        server.add_history({'file': str(self.root / 'a.mp4'), 'title': 'A'})
        server.dashboard({})
        self.assertEqual(json.loads(server.PREFERENCES.read_text())['kind'], 'mp3')
        self.assertEqual(sorted(p.name for p in self.root.iterdir()), ['history.json', 'preferences.json'])


class HandoffRecoveryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name) / 'Premiere Handoff'
        self.root.mkdir()
        for p in (patch.object(server, 'HANDOFF', self.root), patch.dict(server.HANDOFF_JOBS, clear=True)):
            p.start()
            self.addCleanup(p.stop)

    def folder(self, name, state):
        f = self.root / name
        f.mkdir()
        (f / 'request.json').write_text('{}', encoding='utf-8')
        (f / 'status.json').write_text(json.dumps({'version': 1, 'state': state}), encoding='utf-8')
        return f

    def status(self, f):
        return json.loads((f / 'status.json').read_text(encoding='utf-8'))

    def test_a_request_left_working_by_a_quit_is_reported_to_the_panel(self):
        left = self.folder('pr-left', 'working')
        waiting = self.folder('pr-waiting', 'waiting')
        done = self.folder('pr-done', 'done')
        tracked = self.folder('pr-tracked', 'working')
        server.HANDOFF_JOBS[str(tracked)] = 'k'
        server.recover_handoffs()
        self.assertEqual((self.status(left)['state'], self.status(left)['message']),
                         ('error', 'Media Tools closed before finishing. Start it again from the panel.'))
        self.assertEqual(self.status(waiting)['state'], 'waiting')
        self.assertEqual(self.status(done)['state'], 'done')
        self.assertEqual(self.status(tracked)['state'], 'working')
        self.assertFalse(list(self.root.rglob('*.part')))

    def test_the_engine_check_runs_at_most_once_a_day(self):
        with patch.object(server.threading, 'Thread') as thread:
            self.assertEqual(server.periodic_engine_check(1000.0, now=1000.0 + 3600), 1000.0)
            thread.assert_not_called()
            later = 1000.0 + server.ENGINE_CHECK_EVERY
            self.assertEqual(server.periodic_engine_check(1000.0, now=later), later)
            thread.assert_called_once_with(target=server.weekly_engine_check, daemon=True)



def wait_for(condition, timeout=10):
    deadline = time.monotonic() + timeout
    while not condition():
        if time.monotonic() > deadline: raise AssertionError('timed out')
        time.sleep(0.01)


class CancelAndQuitTests(unittest.TestCase):
    def setUp(self):
        p = patch.dict(server.JOBS, clear=True)
        p.start()
        self.addCleanup(p.stop)

    def test_a_tool_that_ignores_sigterm_is_killed(self):
        sent = []

        class Stubborn:   # keeps running whatever it is sent, like a tool that ignores SIGTERM
            pid = 4242
            def poll(self): return None
            def kill(self): sent.append('kill')

        proc = Stubborn()
        job = {'state': 'running', 'proc': proc}
        with patch.object(server.os, 'killpg', lambda pid, sig: sent.append(sig), create=True), \
             patch.object(server, 'KILL', 99):
            timer = server.cancel_job(job, grace=0.05)
            timer.join(5)
        self.assertTrue(job['cancel'])
        self.assertEqual(sent, [server.signal.SIGTERM, 99])

    def test_a_tool_that_stops_on_sigterm_is_left_alone(self):
        sent = []
        proc = type('Quick', (), {'pid': 4242, 'poll': lambda self: None})()
        job = {'state': 'running', 'proc': proc}
        with patch.object(server.os, 'killpg', lambda pid, sig: sent.append(sig), create=True), \
             patch.object(server, 'KILL', 99):
            timer = server.cancel_job(job, grace=0.05)
            job.pop('proc')   # run() lets go once the tool's output ends
            timer.join(5)
        self.assertEqual(sent, [server.signal.SIGTERM])

    def test_cancel_route_uses_the_kill_fallback(self):
        job = {'state': 'running'}
        server.JOBS['k'] = job
        with patch.object(server, 'cancel_job') as cancel:
            h = handler('/cancel')
            raw = json.dumps({'job': 'k'}).encode()
            h.headers['Content-Length'] = str(len(raw)); h.rfile = io.BytesIO(raw)
            h.do_POST()
        self.assertEqual(h.status, [200])
        cancel.assert_called_once_with(job)

    def test_quit_cancels_a_saving_copy_and_waits_for_it_to_clean_up(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        final = root / 'final.mp4'
        final.write_bytes(b'x' * (1 << 20))
        output = root / 'Media'
        output.mkdir()
        copying = threading.Event()
        job = {'state': 'running', 'kind': 'download'}
        server.JOBS['k'] = job

        def slow_fraction(j, value):   # Saving, with no tool running: only the cancel flag can stop it
            copying.set()
            wait_for(lambda: j.get('cancel'))

        def save(j, req):
            with patch.object(server.progress, 'fraction', slow_fraction):
                server.publish_file(j, final, output, 'Sunday')

        threading.Thread(target=server.worker, args=(job, save, {}), daemon=True).start()
        copying.wait(5)
        self.assertTrue(list(output.glob('.vf-*.tmp')))
        with self.assertRaises(SystemExit):
            server.stop_app()
        self.assertEqual(job['state'], 'cancelled')
        self.assertEqual(list(output.iterdir()), [], 'the hidden copy is gone before the app exits')

    def test_saving_sweeps_hidden_copies_left_by_an_old_quit(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        output = Path(folder.name)
        final = output / 'source.bin'
        final.write_bytes(b'media')
        stale, fresh = output / '.vf-old.tmp', output / '.vf-busy.tmp'
        stale.write_bytes(b'left'); fresh.write_bytes(b'copying')
        old = time.time() - server.STALE_COPY - 60
        os.utime(stale, (old, old))
        target = server.publish_file({}, final, output, 'Sunday')
        self.assertEqual(target.read_bytes(), b'media')
        self.assertFalse(stale.exists())
        self.assertTrue(fresh.exists(), 'a copy that may still be running is left alone')


class RouteTests(unittest.TestCase):
    def post(self, path, body):
        h = handler(path)
        raw = json.dumps(body).encode()
        h.headers['Content-Length'] = str(len(raw)); h.rfile = io.BytesIO(raw)
        h.do_POST()
        return h.status[0], json.loads(h.wfile.getvalue())

    def test_retired_routes_are_unknown(self):
        for path in ('/frame', '/lyrics/preview', '/lyrics/rebuild'):
            self.assertEqual(self.post(path, {'x': 1}), (400, {'error': 'Unknown request'}), path)

    def test_the_page_has_a_content_security_policy(self):
        h = handler('/?token=' + server.TOKEN)
        headers = {}
        h.send_header = lambda k, v: headers.__setitem__(k, v)
        with patch.object(server, 'preferences', lambda aside=False: {}), \
             patch.object(server, 'history_rows', lambda: []):
            h.do_GET()
        self.assertEqual(h.status, [200])
        policy = dict(part.strip().split(' ', 1) for part in headers['Content-Security-Policy'].split(';'))
        self.assertEqual(policy['object-src'], "'none'")
        self.assertEqual(policy['base-uri'], "'none'")
        self.assertEqual(policy['frame-ancestors'], "'none'")
        self.assertEqual(policy['script-src'], "'self'")   # YouTube's player is a frame, never a script here
        self.assertEqual(policy['frame-src'], 'https://www.youtube.com')
        # script-src allows no inline code: the page's only inline script is the JSON data block.
        page = h.wfile.getvalue().decode('utf-8')
        inline = [s for s in re.findall(r'<script\b([^>]*)>', page) if 'src=' not in s]
        self.assertEqual(inline, [' id="initialState" type="application/json"'])
        self.assertIsNone(re.search(r'\son[a-z]+\s*=', re.sub(r'<script id="initialState".*?</script>', '', page, flags=re.S)))
        self.assertNotIn('javascript:', page)
        # Every script, style, image and font the page loads is one of its own assets.
        for ref in re.findall(r'(?:src|href)="(/[^"]*)"', page):
            self.assertTrue(ref.startswith('/assets/') and ref[8:] in server.ASSET_TYPES, ref)


class ParentWatch(unittest.TestCase):
    def test_exits_through_sigterm_when_the_app_is_gone(self):
        kills = []
        with patch.object(server.os, 'getppid', side_effect=[42, 42, 1]),              patch.object(server.os, 'kill', side_effect=lambda pid, sig: kills.append(sig)),              patch.object(server.time, 'sleep'):
            server.watch_parent(42)
        self.assertEqual(kills, [server.signal.SIGTERM])

if __name__ == '__main__':
    unittest.main()
