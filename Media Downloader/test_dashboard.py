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
        data['displayName'] = 'User'
        data['tasks'].append(dict(title='Prepare slides', project='Sunday', done=True))
        data['services'].append(dict(title='Morning', when='2030-01-06T09:30', checks=[True] * 5))
        code, saved = self.post(data)
        self.assertEqual(code, 200)
        self.assertEqual(saved['revision'], 1)
        self.assertEqual(self.post({})[1], saved)
        self.assertFalse(server.HISTORY.exists())
        self.assertFalse(server.PREFERENCES.exists())
        self.assertEqual(self.post(data)[0], 400)
        self.assertEqual(self.post({})[1], saved)

    def test_invalid_records_do_not_replace_saved_data(self):
        _, before = self.post({})
        for invalid in [{'services': [dict(title='Bad', when='invalid', checks=[])]},
                        {'tasks': [dict(title=' ', project='', done=True)]},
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

    def test_due_dates_and_ids(self):
        _, data = self.post({})
        data['tasks'] = [dict(title='Cut the reel', project='', done=False, due='2028-02-29'),
                         dict(title='Cut the reel', project='', done=False)]
        code, saved = self.post(data)
        self.assertEqual(code, 200)
        first, second = saved['tasks']
        self.assertEqual((first['due'], second['due']), ('2028-02-29', ''))
        self.assertNotEqual(first['id'], second['id'], 'same title, two tasks')
        saved['tasks'][1]['due'] = '2029-01-05'
        _, again = self.post(saved)
        self.assertEqual([t['id'] for t in again['tasks']], [first['id'], second['id']], 'ids stay put')
        for bad in ('2027-02-29', '2026-13-01', '12/18/2026', '2026-12-18T00:00', 20261218):
            broken = {**again, 'tasks': [{**again['tasks'][0], 'due': bad}]}
            self.assertEqual(self.post(broken)[0], 400, bad)
            self.assertEqual(self.post({})[1]['tasks'], again['tasks'])
        # a repeated id (say, a copied record) gets a new one instead of making two tasks one
        twin = {**again, 'tasks': [again['tasks'][0], dict(again['tasks'][0], title='Other')]}
        _, fixed = self.post(twin)
        self.assertEqual(len({t['id'] for t in fixed['tasks']}), 2)

    def test_old_planner_is_read_and_upgraded_once(self):
        old = {'revision': 4, 'displayName': 'User', 'services': [],
               'tasks': [{'title': 'Old task', 'project': 'Sunday', 'done': False},
                         {'title': 'Done task', 'project': '', 'done': True}]}
        server.DASHBOARD.write_text(json.dumps(old), encoding='utf-8')
        code, data = self.post({})
        self.assertEqual(code, 200)
        self.assertEqual(data['revision'], 4, 'reading is not an edit')
        self.assertEqual([(t['title'], t['project'], t['done'], t['due']) for t in data['tasks']],
                         [('Old task', 'Sunday', False, ''), ('Done task', '', True, '')])
        self.assertTrue(all(t['id'] for t in data['tasks']))
        self.assertEqual(self.post({})[1]['tasks'], data['tasks'], 'the same ids next time')
        self.assertEqual(data['displayName'], 'User')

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


    @patch.object(work_sources, '_credentials', return_value=None)
    def test_chaser_requires_app_token_and_keychain(self, credentials):
        path = '/dashboard/chaser'
        self.assertEqual(self.post({}, path, 'bad')[0], 403)
        credentials.assert_not_called()
        self.assertEqual(self.post({}, path), (200, {'connected': False, 'rows': []}))
        self.assertEqual(self.post({'action': 'complete', 'key': 'x'}, path)[0], 400)


class ChaserTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(work_sources, '_credentials', return_value=('U1', 'private-test-key')))
        self.conn = self.enterContext(patch('work_sources.http.client.HTTPSConnection')).return_value
        self.task = dict(id='t', summary='Same', completed_at=None, due_date='2031-12-13', assignees=[
            dict(id='U2', has_acknowledged=True, completed_at='2030-01-01T00:00:00Z'),
            dict(id='U1', has_acknowledged=False, completed_at=None)])
        self.action = {'key': 'chaser:U1:t', 'action': 'complete'}

    def reply(self, *messages):
        replies = []
        for message in messages:
            obj = io.BytesIO(json.dumps(message).encode())
            obj.status = 200
            replies.append(obj)
        self.conn.getresponse.side_effect = replies

    def page(self, *tasks, cursor=''):
        return dict(ok=True, tasks=tasks or [self.task], response_metadata={'next_cursor': cursor})

    def test_every_page_only_my_assignment_and_no_secrets(self):
        self.reply(self.page(cursor='abc'), self.page(self.task, dict(self.task, id='b', due_date=None)))
        result = work_sources.chaser({})
        self.assertNotIn('private-test-key', str(result))
        self.assertNotIn('U2', str(result))
        self.assertEqual([r['due'] for r in result['rows']], ['2031-12-13', ''])
        self.assertEqual(result['rows'][0]['actions'], ['acknowledge', 'complete'])
        calls = self.conn.request.call_args_list
        self.assertEqual(calls[0].args[:2], ('POST', '/v2/tasks.list'))
        self.assertTrue(json.loads(calls[0].args[2])['assigned_to_me'])
        self.assertEqual(json.loads(calls[1].args[2])['cursor'], 'abc')

    def test_acknowledge_then_complete_for_self_only(self):
        for action, remaining in [('acknowledge', ['complete']), ('complete', [])]:
            before = self.page()
            mine = dict(self.task['assignees'][1], has_acknowledged=True)
            if action == 'complete':
                mine['completed_at'] = '2030-02-01T00:00:00Z'
            self.task = dict(self.task, assignees=[self.task['assignees'][0], mine])
            self.reply(before, dict(ok=True, task=self.task), self.page())
            row = work_sources.chaser(dict(self.action, action=action))['rows'][0]
            self.assertEqual(row['done'], action == 'complete')
            self.assertEqual(row['actions'], remaining)
            write = self.conn.request.call_args_list[-2].args
            self.assertEqual(write[:2], ('POST', '/v2/tasks.' + action))
            self.assertEqual(json.loads(write[2]), {'task_id': 't'})

    def test_reject_unavailable_actions_before_write(self):
        for task, action in [(self.task, 'approve'), (self.task, 'completeForAll'),
                             (dict(self.task, assignees=self.task['assignees'][:1]), 'complete'),
                             (dict(self.task, is_pending_volunteer=True), 'complete'),
                             (dict(self.task, completed_at='2030-01-01T00:00:00Z'), 'complete'),
                             (dict(self.task, assignees=[dict(id='U1', completed_at=None)]), 'acknowledge')]:
            self.reply(self.page(task))
            with self.assertRaises(ValueError):
                work_sources.chaser(dict(self.action, action=action))
        self.assertTrue(all(c.args[1] == '/v2/tasks.list' for c in self.conn.request.call_args_list))

    def test_no_success_on_error_wrong_id_or_unchanged_readback(self):
        for response in [dict(ok=False, error='private-test-key'), dict(ok=True, task=dict(id='other')),
                         dict(ok=True, task=self.task)]:
            self.reply(self.page(), response, self.page())
            with self.assertRaisesRegex(ValueError, 'unconfirmed') as error:
                work_sources.chaser(self.action)
            self.assertNotIn('private-test-key', str(error.exception))

    def test_cursor_loop_never_returns_partial_list(self):
        self.reply(self.page(cursor='abc'), self.page(cursor='abc'))
        with self.assertRaises(ValueError):
            work_sources.chaser({})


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
        self.assertTrue(all(i['readOnly'] for i in items))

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
