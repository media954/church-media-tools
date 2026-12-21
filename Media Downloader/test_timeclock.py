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
        # This Mac's clock, as the store reads it: a little after the made-up morning, never the real date.
        self.now = T0 + 12 * H
        clock = patch.object(timeclock, 'now_ms', lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)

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
        self.assertEqual(self.post({}), (200, {'revision': 0, 'events': [], 'reminders': timeclock.no_reminders()}))
        self.assertFalse(server.TIMECLOCK.exists())
        self.assertFalse(timeclock.reminders_path(server.TIMECLOCK).exists())

    def test_a_day_with_a_break_round_trips(self):
        steps = [('in', T0), ('break', T0 + H), ('resume', T0 + H + 15 * M), ('out', T0 + 2 * H)]
        for revision, (kind, at) in enumerate(steps):
            code, state = self.add(revision, kind, at)
            self.assertEqual(code, 200, state)
        stored = json.loads(server.TIMECLOCK.read_text(encoding='utf-8'))
        self.assertEqual(stored, {'revision': 4, 'events': [{'type': k, 'at': a} for k, a in steps]})
        self.assertEqual(self.post({})[1], dict(stored, reminders=timeclock.no_reminders()), 'a relaunch reads the same log')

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
        self.assertEqual(self.post({})[1]['events'], [])
        self.assertEqual(len(list(self.root.glob('timeclock.damaged-*.json'))), 1)
        server.TIMECLOCK.write_text('not json', encoding='utf-8')
        self.assertEqual(self.post({})[1]['events'], [])

    def test_old_shifts_are_dropped_and_an_open_one_kept(self):
        state = timeclock.fresh()
        day = timeclock.DAY_MS
        for kind, at in [('in', T0), ('out', T0 + H), ('in', T0 + 20 * day), ('break', T0 + 20 * day + H)]:
            state = timeclock.apply(state, {'revision': state['revision'], 'add': {'type': kind, 'at': at}}, now=at)
        self.assertEqual([e['type'] for e in state['events']], ['in', 'break'], 'the shift 20 days ago is gone')
        state = timeclock.apply(state, {'revision': state['revision'], 'add': {'type': 'out', 'at': T0 + 40 * day}}, now=T0 + 40 * day)
        self.assertEqual(len(state['events']), 3, 'a long open shift stays whole until it ends')

    def test_a_time_ahead_of_the_clock_is_refused_before_pruning(self):
        # A finished shift this morning, then a clock-in 20 days ahead (a wrong date): refused, nothing dropped.
        self.add(0, 'in', T0)
        self.add(1, 'out', T0 + H)
        before = server.TIMECLOCK.read_bytes()
        code, reply = self.add(2, 'in', T0 + 20 * timeclock.DAY_MS)
        self.assertEqual(code, 400)
        self.assertIn('ahead of this Mac', reply['error'])
        self.assertEqual(server.TIMECLOCK.read_bytes(), before, 'the log is untouched')
        self.assertEqual(len(self.post({})[1]['events']), 2, 'this morning’s shift is kept')
        # A few minutes ahead (the page's click and this server read the same clock) is fine.
        self.assertEqual(self.add(2, 'in', self.now + 2 * M)[0], 200)
        state = timeclock.fresh()
        with self.assertRaises(ValueError):
            timeclock.apply(state, {'revision': 0, 'add': {'type': 'in', 'at': T0 + 10 * M}}, now=T0)

    def test_a_clock_set_back_is_reported_and_changes_nothing(self):
        # The log's last entry is later than the clock now (the clock went back a day): a new click is refused
        # with a message to check the date, and the log stays exactly as it was for recovery.
        self.add(0, 'in', T0 + 11 * H)
        before = server.TIMECLOCK.read_bytes()
        self.now = T0 + 11 * H - timeclock.DAY_MS
        code, reply = self.add(1, 'out', self.now)
        self.assertEqual(code, 400)
        self.assertIn('later than this Mac’s clock', reply['error'])
        self.assertEqual(server.TIMECLOCK.read_bytes(), before)
        # An ordinary out-of-order time (clock fine) keeps its own message.
        self.now = T0 + 12 * H
        self.assertIn('earlier than the last entry', self.add(1, 'out', T0)[1]['error'])

    def test_a_wrong_date_on_this_mac_cannot_sweep_the_history(self):
        # The page and this server read the same clock, so a Mac set a year ahead passes the "ahead" check. The
        # punches it makes prune from the saved log, one old shift at most, never everything.
        day = timeclock.DAY_MS
        state = timeclock.fresh()
        for i in range(3):
            for kind, at in (('in', T0 + i * day), ('out', T0 + i * day + 8 * H)):
                state = timeclock.apply(state, {'revision': state['revision'], 'add': {'type': kind, 'at': at}}, now=at)
        wrong = T0 + 368 * day
        for kind, at in (('in', wrong), ('out', wrong + 8 * H)):
            state = timeclock.apply(state, {'revision': state['revision'], 'add': {'type': kind, 'at': at}}, now=at)
        self.assertGreaterEqual(len(state['events']), 6, 'at most one real shift dropped')
        self.assertEqual(state['events'][-6:-2], [{'type': 'in', 'at': T0 + day}, {'type': 'out', 'at': T0 + day + 8 * H},
                                                  {'type': 'in', 'at': T0 + 2 * day}, {'type': 'out', 'at': T0 + 2 * day + 8 * H}])

    def test_entries_later_than_the_clock_can_be_removed(self):
        self.add(0, 'in', T0)
        self.add(1, 'out', T0 + H)
        # The date was wrong (a day ahead) for one punch, then fixed.
        self.now = T0 + 25 * H
        self.assertEqual(self.add(2, 'in', self.now)[0], 200)
        self.now = T0 + 2 * H
        self.assertIn('later than this Mac’s clock', self.add(3, 'out', self.now)[1]['error'])
        self.assertEqual(self.post({'revision': 2, 'drop_future': True})[0], 400, 'an older revision is refused')
        for bad in ({'revision': 3, 'drop_future': 1}, {'revision': 3, 'drop_future': True, 'add': {'type': 'out', 'at': T0}}):
            self.assertEqual(self.post(bad)[0], 400, bad)
        code, state = self.post({'revision': 3, 'drop_future': True})
        self.assertEqual(code, 200, state)
        self.assertEqual((state['revision'], state['events']), (4, [{'type': 'in', 'at': T0}, {'type': 'out', 'at': T0 + H}]),
                         'only the future entry is gone')
        self.assertEqual(json.loads(server.TIMECLOCK.read_text(encoding='utf-8'))['events'], state['events'])
        code, reply = self.post({'revision': 4, 'drop_future': True})
        self.assertEqual(code, 400)
        self.assertIn('No time clock entry', reply['error'])
        self.assertEqual(self.add(4, 'in', self.now)[0], 200, 'the clock works again')

    def test_reminders_are_kept_apart_and_checked(self):
        self.add(0, 'in', T0)
        log = server.TIMECLOCK.read_bytes()
        doc = {'days': [5, 1, 2], 'start': {'on': True, 'at': '09:00'}, 'end': {'on': False, 'at': '17:30'},
               'seen': {'start': '2026-12-15'}, 'snooze': {'kind': 'start', 'date': '2026-12-15', 'until': T0 + 10 * M}}
        code, reply = self.post({'reminders': doc})
        self.assertEqual(code, 200, reply)
        self.assertEqual(reply['reminders']['days'], [1, 2, 5], 'days in order')
        self.assertEqual(reply['events'], [{'type': 'in', 'at': T0}], 'the log comes back with them')
        self.assertEqual(server.TIMECLOCK.read_bytes(), log, 'timeclock.json is not touched')
        self.assertEqual(json.loads(server.TIMECLOCK.read_text(encoding='utf-8')).keys(), {'revision', 'events'})
        self.assertEqual(self.post({})[1]['reminders'], reply['reminders'], 'a relaunch reads them back')
        for bad in [dict(doc, days=[7]), dict(doc, days=[1, 1]), dict(doc, start={'on': True, 'at': '9:00'}),
                    dict(doc, start={'on': 'yes', 'at': ''}), dict(doc, seen={'other': '2026-12-15'}),
                    dict(doc, seen={'cue': 'today'}), dict(doc, snooze={'kind': 'start', 'date': '2026-12-15', 'until': 1.5}),
                    dict(doc, extra=1), [], None]:
            self.assertEqual(self.post({'reminders': bad})[0], 400, bad)
        self.assertEqual(self.post({'reminders': doc, 'revision': 1})[0], 400, 'never mixed with a clock change')
        self.assertEqual(self.post({})[1]['reminders']['days'], [1, 2, 5], 'a refused change keeps the last')
        timeclock.reminders_path(server.TIMECLOCK).write_text('{"days": "weekdays"}', encoding='utf-8')
        self.assertEqual(self.post({})[1]['reminders'], timeclock.no_reminders(), 'a damaged file means none')
        self.assertEqual(len(list(self.root.glob('timeclock-reminders.damaged-*.json'))), 1)

    def test_unauthorised_requests_are_refused(self):
        self.assertEqual(self.post({}, token='wrong')[0], 403)

    def test_packaged_and_served(self):
        build = (server.ROOT / 'build_app.py').read_text(encoding='utf-8')
        self.assertIn("'timeclock.py'", build)
        page = (server.ROOT / 'index.html').read_text(encoding='utf-8')
        for name in ('timeclock.js', 'clockview.js', 'timeclock.css'):
            self.assertIn(name, server.ASSET_TYPES)
            self.assertIn('/assets/' + name, page)

    def test_closing_or_quitting_asks_one_question(self):
        # The Swift can't run here: this checks its shape. One reply to a terminate request, the window's close
        # asked first (before the page is gone), the clock's question composed with the download one, and log
        # out, restart and shut down never held up.
        swift = (server.ROOT / 'App.swift').read_text(encoding='utf-8')
        self.assertEqual(swift.count('NSApp.reply(toApplicationShouldTerminate'), 1, 'one reply path')
        self.assertEqual(swift.count('Cancel the current operation and quit?'), 1, 'the download question once')
        for part in ('NSWindowDelegate', 'func windowShouldClose', 'window.delegate=self', 'isReleasedWhenClosed=false',
                     'window.vfClockQuit.check()', 'window.vfClockQuit.save()', 'willPowerOffNotification',
                     'systemIsQuitting()', '.terminateCancel', 'quitConfirmed'):
            self.assertIn(part, swift)
        view = (server.ROOT / 'assets' / 'clockview.js').read_text(encoding='utf-8')
        self.assertIn('win.vfClockQuit = quit', view)

    def test_nothing_leaves_this_mac(self):
        source = (server.ROOT / 'timeclock.py').read_text(encoding='utf-8')
        for word in ('urllib', 'http', 'socket', 'requests', 'subprocess'):
            self.assertNotIn('import ' + word, source)
        script = (server.ROOT / 'assets' / 'timeclock.js').read_text(encoding='utf-8')
        self.assertNotIn('fetch(', script)
        self.assertNotIn('jibble.io', script.lower())


if __name__ == '__main__':
    unittest.main()
