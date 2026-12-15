"""Home's time clock store (timeclock.py and POST /timeclock): local, atomic, one change per revision."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server
import timeclock

M = 60000
H = 60 * M
T0 = 1797325200000   # a made-up morning, as epoch milliseconds


class TimeClockTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        for key, value in [('TIMECLOCK', self.root / 'timeclock.json'), ('DASHBOARD', self.root / 'dashboard.json'),
                           ('HISTORY', self.root / 'history.json'), ('PREFERENCES', self.root / 'preferences.json')]:
            context = patch.object(server, key, value)
            context.start()
            self.addCleanup(context.stop)

    def post(self, change, token=server.TOKEN):
        body = json.dumps(change).encode()
        handler = object.__new__(server.Handler)
        handler.headers = {'Content-Length': str(len(body)), 'X-Token': token}
        handler.path = '/timeclock'
        handler.rfile = io.BytesIO(body)
        response = []
        handler.reply = lambda code, data: response.append((code, data))
        handler.do_POST()
        return response[0]

    def add(self, revision, kind, at):
        return self.post({'revision': revision, 'add': {'type': kind, 'at': at}})

    def test_starts_empty_and_reading_never_writes(self):
        self.assertEqual(self.post({}), (200, {'revision': 0, 'events': []}))
        self.assertFalse(server.TIMECLOCK.exists())

    def test_a_day_with_a_break_round_trips(self):
        steps = [('in', T0), ('break', T0 + H), ('resume', T0 + H + 15 * M), ('out', T0 + 2 * H)]
        for revision, (kind, at) in enumerate(steps):
            code, state = self.add(revision, kind, at)
            self.assertEqual(code, 200, state)
        stored = json.loads(server.TIMECLOCK.read_text(encoding='utf-8'))
        self.assertEqual(stored, {'revision': 4, 'events': [{'type': k, 'at': a} for k, a in steps]})
        self.assertEqual(self.post({})[1], stored, 'a relaunch reads the same log')

    def test_a_repeated_click_is_refused_not_recorded_twice(self):
        self.assertEqual(self.add(0, 'in', T0)[0], 200)
        code, reply = self.add(0, 'in', T0 + 1)
        self.assertEqual(code, 400)
        self.assertIn('changed', reply['error'])
        self.assertEqual(len(self.post({})[1]['events']), 1)

    def test_only_valid_transitions_in_time_order(self):
        self.assertEqual(self.add(0, 'out', T0)[0], 400, 'out before in')
        self.assertEqual(self.add(0, 'break', T0)[0], 400, 'break before in')
        self.add(0, 'in', T0)
        self.assertEqual(self.add(1, 'resume', T0 + M)[0], 400, 'resume without a break')
        self.assertEqual(self.add(1, 'break', T0 - M)[0], 400, 'earlier than the last entry')
        for bad in [{'type': 'out', 'at': '10:00'}, {'type': 'out', 'at': 1.5}, {'type': 'out', 'at': True},
                    {'type': 'delete', 'at': T0}, {'type': 'out', 'at': T0 + M, 'note': 'x'}, {'type': 'out', 'at': -1}]:
            self.assertEqual(self.post({'revision': 1, 'add': bad})[0], 400, bad)
        self.assertEqual(self.post({'revision': 1})[0], 400)
        self.assertEqual(self.post({})[1]['events'], [{'type': 'in', 'at': T0}])

    def test_clock_out_during_a_break(self):
        self.add(0, 'in', T0)
        self.add(1, 'break', T0 + H)
        code, state = self.add(2, 'out', T0 + H + 30 * M)
        self.assertEqual(code, 200)
        self.assertEqual(timeclock.mode(state['events']), 'off')
        self.assertEqual(self.add(3, 'resume', T0 + 2 * H)[0], 400, 'the break ended with the shift')

    def test_a_failed_write_keeps_the_last_saved_state(self):
        self.add(0, 'in', T0)
        before = server.TIMECLOCK.read_bytes()
        with patch('os.replace', side_effect=OSError('disk full (made up)')):
            code, reply = self.add(1, 'out', T0 + H)
        self.assertEqual(code, 400)
        self.assertIn('disk full', reply['error'])
        self.assertEqual(server.TIMECLOCK.read_bytes(), before)
        self.assertEqual(list(self.root.glob('*.part')), [], 'no partial file left')
        self.assertEqual(self.add(1, 'out', T0 + H)[0], 200, 'the same change saves on retry')

    def test_a_damaged_file_is_set_aside(self):
        server.TIMECLOCK.write_text('{"revision": 2, "events": [{"type": "out", "at": 5}]}', encoding='utf-8')
        self.assertEqual(self.post({})[1], {'revision': 0, 'events': []})
        self.assertEqual(len(list(self.root.glob('timeclock.damaged-*.json'))), 1)
        server.TIMECLOCK.write_text('not json', encoding='utf-8')
        self.assertEqual(self.post({})[1], {'revision': 0, 'events': []})

    def test_old_shifts_are_dropped_and_an_open_one_kept(self):
        state = timeclock.fresh()
        day = timeclock.DAY_MS
        for kind, at in [('in', T0), ('out', T0 + H), ('in', T0 + 20 * day), ('break', T0 + 20 * day + H)]:
            state = timeclock.apply(state, {'revision': state['revision'], 'add': {'type': kind, 'at': at}})
        self.assertEqual([e['type'] for e in state['events']], ['in', 'break'], 'the shift 20 days ago is gone')
        state = timeclock.apply(state, {'revision': state['revision'], 'add': {'type': 'out', 'at': T0 + 40 * day}})
        self.assertEqual(len(state['events']), 3, 'a long open shift stays whole until it ends')

    def test_unauthorised_requests_are_refused(self):
        self.assertEqual(self.post({}, token='wrong')[0], 403)

    def test_packaged_and_served(self):
        build = (server.ROOT / 'build_app.py').read_text(encoding='utf-8')
        self.assertIn("'timeclock.py'", build)
        page = (server.ROOT / 'index.html').read_text(encoding='utf-8')
        for name in ('timeclock.js', 'clockview.js', 'timeclock.css'):
            self.assertIn(name, server.ASSET_TYPES)
            self.assertIn('/assets/' + name, page)

    def test_nothing_leaves_this_mac(self):
        source = (server.ROOT / 'timeclock.py').read_text(encoding='utf-8')
        for word in ('urllib', 'http', 'socket', 'requests', 'subprocess'):
            self.assertNotIn('import ' + word, source)
        script = (server.ROOT / 'assets' / 'timeclock.js').read_text(encoding='utf-8')
        self.assertNotIn('fetch(', script)
        self.assertNotIn('jibble.io', script.lower())


if __name__ == '__main__':
    unittest.main()
