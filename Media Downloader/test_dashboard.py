"""Exercise the app's authenticated planner without opening sockets or user files."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server
import work_sources


class DashboardTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for key, value in [('DASHBOARD', self.root / 'dashboard.json'),
                           ('HISTORY', self.root / 'history.json'),
                           ('PREFERENCES', self.root / 'preferences.json'),
                           ('OUTPUT', self.root)]:
            context = patch.object(server, key, value)
            context.start()
            self.addCleanup(context.stop)

    def post(self, change, path='/dashboard', token=server.TOKEN):
        body = json.dumps(change).encode()
        handler = object.__new__(server.Handler)
        handler.headers = {'Content-Length': str(len(body)), 'X-Token': token}
        handler.path = path
        handler.rfile = io.BytesIO(body)
        response = []
        handler.reply = lambda code, data: response.append((code, data))
        handler.do_POST()
        return response[0]

    def test_local_planner_round_trip(self):
        status, data = self.post({})
        self.assertEqual(status, 200)
        self.assertEqual((data['tasks'], data['localTasks']), ([], {'count': 0, 'skipped': 0}))
        data['displayName'] = 'User'
        data['services'].append(dict(title='Morning', when='2030-01-06T09:30', checks=[True] * 5))
        code, saved = self.post(data)
        self.assertEqual(code, 200)
        self.assertEqual(saved['revision'], 1)
        self.assertEqual(self.post({})[1], saved)
        self.assertFalse(server.DASHBOARD.with_name('local-tasks.json').exists(), 'nothing kept aside: no file')
        self.assertFalse(server.HISTORY.exists())
        self.assertFalse(server.PREFERENCES.exists())
        self.assertEqual(self.post(data)[0], 400)
        self.assertEqual(self.post({})[1], saved)

    def test_invalid_records_do_not_replace_saved_data(self):
        _, before = self.post({})
        for invalid in [{'services': [dict(title='Bad', when='invalid', checks=[])]},
                        {'services': [dict(title=' ', when='2030-01-06T09:30', checks=[True] * 5)]},
                        {'displayName': 'a' * 41}]:
            self.assertEqual(self.post({**before, **invalid})[0], 400)
            self.assertEqual(self.post({})[1], before)

    def test_stars_and_chaser_link_are_local_preferences(self):
        _, before = self.post({})
        code, saved = self.post({**before, 'stars': ['VF-MEDIA-TASK:sample-1', 'VF-MEDIA-TASK:sample-1'],
                                 'chaserLink': 'https://example.invalid/my-tasks'})
        self.assertEqual(code, 200)
        self.assertEqual(saved['stars'], ['VF-MEDIA-TASK:sample-1'])
        self.assertEqual(saved['chaserLink'], 'https://example.invalid/my-tasks')
        self.assertEqual(saved['tasks'], before['tasks'], 'a star never copies or changes a task')
        # Older pages that don't send them keep what was saved.
        code, kept = self.post({k: v for k, v in saved.items() if k not in ('stars', 'chaserLink')})
        self.assertEqual((code, kept['stars'], kept['chaserLink']), (200, saved['stars'], saved['chaserLink']))
        for invalid in [{'stars': 'x'}, {'stars': [3]}, {'chaserLink': 'http://example.invalid'},
                        {'chaserLink': 'javascript:alert(1)'}]:
            self.assertEqual(self.post({**kept, **invalid})[0], 400)
            self.assertEqual(self.post({})[1], kept)

    def test_every_asset_the_page_loads_is_served(self):
        # 1.31.0 loaded /assets/login.js but never served it (403), so Open at Login could never turn on.
        import re
        page = (Path(server.__file__).parent / 'index.html').read_text(encoding='utf-8')
        wanted = set(re.findall(r'(?:src|href)="/assets/([^"?#]+)"', page))
        self.assertTrue(wanted)
        self.assertEqual(sorted(wanted - set(server.ASSET_TYPES)), [])

    def test_cancel_of_a_finished_job_says_so(self):
        code, data = self.post({'job': 'no-such-job'}, '/cancel')
        self.assertEqual((code, data), (400, {'error': 'That job has already finished.'}))

    def test_cancel_leaves_retained_finished_jobs_unchanged(self):
        jobs = {'done-job': {'state': 'done', 'message': 'Saved to your chosen folder', 'percent': 100},
                'cancelled-job': {'state': 'cancelled', 'message': 'Cancelled.'},
                'error-job': {'state': 'error', 'message': 'Could not download.'},
                'running-job': {'state': 'running', 'message': 'Starting…'}}
        before = json.loads(json.dumps(jobs))
        with patch.dict(server.JOBS, jobs, clear=True):
            for key in ('done-job', 'cancelled-job', 'error-job', 'no-such-job'):
                code, data = self.post({'job': key}, '/cancel')
                self.assertEqual((code, data), (400, {'error': 'That job has already finished.'}), key)
            for key in ('done-job', 'cancelled-job', 'error-job'):
                self.assertEqual(server.JOBS[key], before[key], f'{key} must not be changed')
            self.assertEqual(self.post({'job': 'running-job'}, '/cancel'), (200, {'ok': True}))
            self.assertTrue(server.JOBS['running-job']['cancel'])

    def get(self, path):
        handler = object.__new__(server.Handler)
        handler.headers = {'X-Token': server.TOKEN}
        handler.path = path
        handler.wfile = io.BytesIO()
        status = []
        handler.send_response = status.append
        handler.send_header = lambda *a: None
        handler.end_headers = lambda: None
        response = []
        handler.reply = lambda code, data: response.append((code, data))
        handler.do_GET()
        return response[0] if response else (status[0], handler.wfile.getvalue().decode())

    def test_history_readers_survive_a_damaged_root(self):
        # null (and other non-list roots) used to raise TypeError in the readers.
        for damaged in ('null', '{"title": "x"}', '7', '"text"', '{not json'):
            server.HISTORY.write_text(damaged)
            code, page = self.get('/?token=' + server.TOKEN)
            self.assertEqual(code, 200, damaged)
            self.assertIn('"history": []', page)
            code, data = self.get('/history')
            self.assertEqual(code, 500, damaged)
            self.assertIn('History could not be read', data['error'])
            with self.assertRaises(ValueError):
                server.history_rows()
            self.assertIsNone(server.record_for(str(self.root / 'clip.mp4')))
            self.assertEqual(server.lyrics_state()['recent'], [])
            self.assertEqual(self.post({'file': str(self.root / 'clip.mp4')}, '/folder'),
                             (400, {'error': 'Choose a completed download.'}))
            # The writers still move the damaged file aside rather than overwrite it.
            server.add_history({'file': str(self.root / 'new.mp4'), 'title': 'New'})
            self.assertEqual([r['title'] for r in server.history_rows()], ['New'])
            kept = list(self.root.glob('history.damaged-*.json'))
            self.assertTrue(any(p.read_text() == damaged for p in kept), damaged)
            for p in kept: p.unlink()

    def test_history_rows_keep_only_well_formed_fields(self):
        clip = self.root / 'clip.mp4'
        clip.write_bytes(b'x')
        server.HISTORY.write_text(json.dumps([
            None, 3, 'text', ['list'], {'title': 'No file'}, {'file': 5, 'title': 'Bad file'},
            {'file': str(clip), 'title': 12, 'date': ['x'], 'request': {'url': 9, 'site': None, 'start': 1}},
            {'file': str(clip), 'title': 'Sunday', 'date': '2026-12-06', 'request': 'not a dict'}]))
        code, rows = self.get('/history')
        self.assertEqual(code, 200)
        self.assertEqual(rows, [{'file': str(clip), 'request': {'start': 1}, 'missing': False},
                                {'file': str(clip), 'title': 'Sunday', 'date': '2026-12-06', 'missing': False}])
        code, page = self.get('/?token=' + server.TOKEN)
        self.assertEqual(code, 200)
        self.assertIn('"title": "Sunday"', page)
        self.assertNotIn('No file', page)

    @patch.object(server.subprocess, 'run')
    def test_folder_ignores_supplied_path_and_checks_token(self, run):
        path = '/dashboard/destination'
        self.assertEqual(self.post({}, token='wrong')[0], 403)
        self.assertEqual(self.post({}, path, 'wrong')[0], 403)
        run.assert_not_called()
        self.assertEqual(self.post({'folder': '/other'}, path)[0], 200)
        run.assert_called_once_with(['open', str(server.destination().resolve())], check=True)

    def test_assets_available(self):
        html = (server.ROOT / 'index.html').read_text(encoding='utf-8')
        for name in ('dashboard.css', 'dashboard.js'):
            self.assertIn(name, server.ASSET_TYPES)
            self.assertIn('/assets/' + name, html)
            self.assertTrue((server.ROOT / 'assets' / name).is_file())

    def kept(self):
        return json.loads(server.DASHBOARD.with_name('local-tasks.json').read_text(encoding='utf-8'))['tasks']

    def test_tasks_from_this_mac_move_aside_verbatim_and_recover_one_by_one(self):
        # The Mac review's case: a valid task beside a null sibling, plus older records without ids or dates.
        records = [{'id': 'aaaaaa1', 'title': 'Made-up valid task', 'project': 'Sunday', 'done': False, 'due': '2030-01-07'},
                   None,
                   {'title': 'Made-up task from before ids', 'project': '', 'done': True},
                   {'id': 'aaaaaa1', 'title': 'Made-up copy with the same id', 'due': '2030-02-30'},
                   {'title': '   '}, 'not a task',
                   {'id': 'BAD ID', 'title': 'Made-up task with a bad id', 'project': 7, 'done': 'yes', 'due': '2030-01-08'}]
        old = {'revision': 4, 'displayName': 'User', 'services': [], 'stars': ['local:aaaaaa1'], 'tasks': records}
        server.DASHBOARD.write_text(json.dumps(old), encoding='utf-8')
        code, data = self.post({})
        self.assertEqual(code, 200)
        self.assertEqual(data['tasks'], [], 'Home and My tasks never get them')
        self.assertEqual(data['localTasks'], {'count': 4, 'skipped': 3})
        self.assertEqual(data['revision'], 5, 'moving them is a change: an older window can\u2019t save them back')
        self.assertEqual((data['displayName'], data['stars']), ('User', ['local:aaaaaa1']), 'the rest of the planner stays')
        self.assertEqual(self.kept(), records, 'kept exactly as stored, damaged records included')
        stored = json.loads(server.DASHBOARD.read_text(encoding='utf-8'))
        self.assertEqual(stored['tasks'], [])
        code, listed = self.post({}, path='/dashboard/local')
        self.assertEqual(code, 200)
        tasks = listed['tasks']
        self.assertEqual([t['title'] for t in tasks], ['Made-up valid task', 'Made-up task from before ids',
                                                       'Made-up copy with the same id', 'Made-up task with a bad id'])
        self.assertEqual(tasks[0], {'key': 'local:aaaaaa1', 'id': 'aaaaaa1', 'title': 'Made-up valid task',
                                    'project': 'Sunday', 'done': False, 'due': '2030-01-07'})
        self.assertEqual(len({t['key'] for t in tasks}), 4, 'every key is its own')
        self.assertEqual((tasks[2]['due'], tasks[3]['project'], tasks[3]['done']), ('', '', False), 'bad fields dropped, task kept')
        self.assertEqual(listed['skipped'], 3)
        self.assertEqual(self.post({}, path='/dashboard/local')[1]['tasks'], tasks, 'the same keys every read')
        # Reading again changes nothing: no new revision, nothing added twice.
        again = self.post({})[1]
        self.assertEqual((again['revision'], again['localTasks']['count']), (5, 4))
        self.assertEqual(self.kept(), records)

    def test_a_stale_window_cannot_put_tasks_back_and_sent_tasks_are_kept(self):
        server.DASHBOARD.write_text(json.dumps({'revision': 2, 'services': [], 'tasks': [
            {'id': 'bbbbbb1', 'title': 'Made-up old task', 'project': '', 'done': False, 'due': ''}]}), encoding='utf-8')
        stale = {'revision': 2, 'displayName': '', 'services': [], 'tasks': [
            {'id': 'bbbbbb1', 'title': 'Made-up old task', 'project': '', 'done': True, 'due': ''}]}
        self.assertEqual(self.post(stale)[0], 400, 'the move made a new revision')
        self.assertEqual(len(self.kept()), 1)
        # A current page that still sends a task (an older script): kept aside with the rest, never stored as a task.
        code, saved = self.post({**stale, 'revision': 3})
        self.assertEqual(code, 200)
        self.assertEqual((saved['tasks'], saved['localTasks']['count']), ([], 2))
        self.assertEqual([t['done'] for t in self.kept()], [False, True], 'both versions kept')
        self.post({**stale, 'revision': 4})
        self.assertEqual(len(self.kept()), 2, 'the same record isn\u2019t added twice')

    def test_tasks_stay_in_the_planner_when_they_cannot_be_kept_aside(self):
        server.DASHBOARD.with_name('local-tasks.json').mkdir()   # unreadable and unwritable as a file
        server.DASHBOARD.write_text(json.dumps({'revision': 1, 'services': [], 'tasks': [
            {'id': 'cccccc1', 'title': 'Made-up stuck task'}]}), encoding='utf-8')
        code, data = self.post({})
        self.assertEqual(code, 200)
        self.assertEqual((data['tasks'], data['revision'], data['localTasks']['count']), ([], 1, 1), 'listed, never shown')
        self.assertEqual(json.loads(server.DASHBOARD.read_text(encoding='utf-8'))['tasks'][0]['id'], 'cccccc1', 'not lost')
        self.assertEqual(self.post({}, path='/dashboard/local')[1]['tasks'][0]['key'], 'local:cccccc1')
        self.assertEqual(self.post({**data, 'tasks': [{'title': 'Made-up new'}]})[0], 400, 'nothing dropped on save')
        self.assertEqual(self.post({**data, 'displayName': 'Made-up'})[0], 400, 'an ordinary save keeps them too')
        self.assertEqual(json.loads(server.DASHBOARD.read_text(encoding='utf-8'))['tasks'][0]['id'], 'cccccc1')

    def test_a_damaged_kept_file_is_set_aside_not_overwritten(self):
        kept = server.DASHBOARD.with_name('local-tasks.json')
        kept.write_text('{not json', encoding='utf-8')
        server.DASHBOARD.write_text(json.dumps({'revision': 1, 'services': [], 'tasks': [{'title': 'Made-up task'}]}), encoding='utf-8')
        self.assertEqual(self.post({})[1]['localTasks']['count'], 1)
        aside = list(self.root.glob('local-tasks.damaged-*.json'))
        self.assertEqual([p.read_text(encoding='utf-8') for p in aside], ['{not json'])

    @patch('server.subprocess.run')
    def test_reveal_kept_tasks_only_when_there_are_some(self, run):
        self.assertEqual(self.post({}, path='/dashboard/local/reveal')[0], 400)
        run.assert_not_called()
        server.DASHBOARD.write_text(json.dumps({'revision': 1, 'services': [], 'tasks': [{'title': 'Made-up'}]}), encoding='utf-8')
        self.post({})
        self.assertEqual(self.post({}, path='/dashboard/local/reveal')[0], 200)
        self.assertEqual(run.call_args[0][0], ['open', '-R', str(server.DASHBOARD.with_name('local-tasks.json'))])
        self.assertEqual(self.post({}, path='/dashboard/local/reveal', token='wrong')[0], 403)

    def test_remote_work_is_never_stored(self):
        _, data = self.post({})
        self.assertEqual(data['remote'], [])
        self.assertTrue(all(s['state'] == 'not-connected' for s in data['sources']))
        data['remote'] = [{'key': 'chaser:w:1', 'title': 'Not mine to save'}]
        _, saved = self.post(data)
        stored = json.loads(server.DASHBOARD.read_text(encoding='utf-8'))
        self.assertNotIn('remote', stored)
        self.assertNotIn('sources', stored)
        self.assertEqual(saved['remote'], [])

    def test_build_packages_every_module_the_server_imports(self):
        build = (server.ROOT / 'build_app.py').read_text(encoding='utf-8')
        for name in ('lyrics', 'updater', 'progress', 'engine', 'work_sources'):
            self.assertIn(f"'{name}.py'", build)
        self.assertIn('work.js', server.ASSET_TYPES)
        self.assertIn('/assets/work.js', (server.ROOT / 'index.html').read_text(encoding='utf-8'))


class WorkSourceTests(unittest.TestCase):
    """The fictional acceptance fixture from the brief: only this person's work, once each."""
    ME = 'U-me'

    def record(self, rid, **extra):
        return dict({'id': rid, 'workspace': 'W1', 'title': 'Task ' + rid}, **extra)

    def test_only_my_work_once(self):
        records = [
            ('Chaser', self.record('1', assignees=[self.ME], due='2030-01-07')),                  # assigned to me
            ('Chaser', self.record('2', assignees=['U-other'], owner=self.ME, due='2030-01-01')),  # I assigned it to someone else
            ('Chaser', self.record('3', owner=self.ME, refs=['slack:C1:1700000000.1'])),           # self-assigned, linked in Slack
            ('Slack', self.record('9', assignees=[self.ME], refs=['slack:C1:1700000000.1'])),     # the same task, in Slack
            ('Slack', self.record('4', mentions=[self.ME])),                                       # only a mention
            ('Chaser', self.record('5', assignees=[self.ME, 'U-other'], done_by=['U-other'])),    # someone else finished it
            ('Chaser', self.record('6', assignees=[self.ME], title='Task 1')),                    # same title, other task
        ]
        items = work_sources.merge([work_sources.normalize(r, src, self.ME) for src, r in records])
        self.assertEqual([i['key'] for i in items], ['chaser:W1:1', 'chaser:W1:3', 'chaser:W1:5', 'chaser:W1:6'])
        self.assertFalse(items[2]['done'], 'done for them is not done for me')
        self.assertTrue(all(i['readOnly'] and i['assigned'] for i in items))

    def test_dates_and_links(self):
        item = work_sources.normalize(self.record('1', assignees=[self.ME], due='2030-02-30',
                                                  due_at='2030-01-08T23:30:00-05:00', link='javascript:alert(1)'),
                                      'Chaser', self.ME)
        self.assertEqual(item['due'], '', 'impossible date dropped, never invented')
        self.assertEqual(item['dueAt'], '2030-01-08T23:30:00-05:00', 'the instant and its offset kept')
        self.assertEqual(item['link'], '')
        self.assertIsNone(work_sources.normalize(self.record('1', assignees=['me']), 'Chaser', ''), 'no identity, nothing')
        self.assertEqual(work_sources.normalize(self.record('2', owner=self.ME, due_at='2030-01-08T10:00'), 'Chaser', self.ME)['dueAt'],
                         '', 'an instant without a zone is not trusted')

    def test_valid_day(self):
        self.assertEqual(work_sources.valid_day('2028-02-29'), '2028-02-29')
        self.assertEqual(work_sources.valid_day(''), '')
        for bad in ('2027-02-29', '2026-1-5', ' 2026-01-05', '2026-01-05T00:00'):
            with self.assertRaises(ValueError):
                work_sources.valid_day(bad)
