"""Exercise the app's authenticated planner without opening sockets or user files."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server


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
