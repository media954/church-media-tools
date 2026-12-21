"""Transcribe timeline audio: requests the Premiere panel leaves in the handoff folder.

Runs anywhere: the transcription job itself is replaced by a stand-in, and every folder is temporary.
The real FFmpeg cut, Whisper and the panel's export still need checking on the Mac.
"""
import json, os, tempfile, time, unittest
from pathlib import Path
from unittest.mock import patch

import server


class HandoffTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / 'Premiere Handoff'
        self.root.mkdir()
        patches = [patch.object(server, 'HANDOFF', self.root), patch.dict(server.HANDOFF_JOBS, clear=True),
                   patch.dict(server.JOBS, clear=True),
                   patch.object(server.lyrics, 'status', lambda p, m: {'state': 'ready', 'message': 'Ready.'}),
                   patch.object(server, 'lyrics_paths', lambda: {})]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.tmp.cleanup)

    def request(self, name='pr-1', **fields):
        folder = self.root / name
        folder.mkdir()
        (folder / 'timeline.wav').write_bytes(b'RIFF')
        req = {'version': 1, 'from': 'premiere', 'audio': 'timeline.wav', 'start': 12.5, 'end': 40, 'title': 'Sunday', 'words': 4}
        req.update(fields)
        (folder / 'request.json').write_text(json.dumps(req), encoding='utf-8')
        return folder

    def status(self, folder):
        return json.loads((folder / 'status.json').read_text(encoding='utf-8'))

    def test_a_request_starts_one_job_and_its_progress_and_result_are_reported(self):
        folder = self.request()
        started = []

        def fake_start(fn, req):
            started.append((fn, req))
            server.JOBS['k'] = {'state': 'running', 'stage': 'Transcribing', 'percent': 42.0}
            return {'job': 'k'}

        with patch.object(server, 'start_job', fake_start):
            server.handoff_tick()
            self.assertEqual(len(started), 1)
            fn, req = started[0]
            self.assertIs(fn, server.premiere_job)
            self.assertEqual((req['start'], req['end'], req['title'], req['mode']), (12.5, 40.0, 'Sunday', 'premiere'))
            self.assertEqual(self.status(folder)['state'], 'working')
            server.handoff_tick()   # still running: progress, and never a second job
            self.assertEqual(len(started), 1)
            self.assertEqual((self.status(folder)['stage'], self.status(folder)['percent']), ('Transcribing', 42.0))
            server.JOBS['k'].update(state='done', result={'files': {'premiere': '/lib/Sunday/01 - PREMIERE CAPTIONS - Sunday.json'}, 'folder': '/lib/Sunday'})
            server.handoff_tick()
            self.assertEqual(self.status(folder)['state'], 'done')
            self.assertEqual(self.status(folder)['captions'], '/lib/Sunday/01 - PREMIERE CAPTIONS - Sunday.json')
            server.handoff_tick()   # a finished request is never started again
            self.assertEqual(len(started), 1)

    def test_a_busy_app_says_waiting_then_starts_it_later(self):
        folder = self.request()
        busy = [True]

        def fake_start(fn, req):
            if busy[0]: raise ValueError('Wait for the current job or cancel it first.')
            server.JOBS['k'] = {'state': 'running'}
            return {'job': 'k'}

        with patch.object(server, 'start_job', fake_start):
            server.handoff_tick()
            self.assertEqual(self.status(folder)['state'], 'waiting')
            busy[0] = False
            server.handoff_tick()
            self.assertEqual(self.status(folder)['state'], 'working')

    def test_a_timeline_called_timeline_never_overwrites_the_export(self):
        folder = self.request(title='timeline')
        req = server.handoff_request(folder)
        outputs = []
        with patch.object(server, 'run', lambda job, args, env=None: (outputs.append(args[-1]), Path(args[-1]).write_bytes(b'RIFF'))), \
             patch.object(server.lyrics, 'prepare', lambda *a, **k: None), \
             patch.object(server, 'destination', lambda: Path(self.tmp.name) / 'Library'):
            server.premiere_job({'state': 'running'}, req)
        self.assertNotEqual(Path(outputs[0]), folder / 'timeline.wav')

    def test_errors_are_written_back_in_plain_words(self):
        bad = self.request('pr-bad', start=30, end=10)
        escape = self.request('pr-escape', audio='../other.wav')
        with patch.object(server, 'start_job', lambda fn, req: self.fail('must not start')):
            server.handoff_tick()
        self.assertIn('start and end', self.status(bad)['message'])
        self.assertIn('no audio file', self.status(escape)['message'])

    def test_without_the_captions_setup_the_panel_is_told_what_to_do(self):
        folder = self.request()
        with patch.object(server.lyrics, 'status', lambda p, m: {'state': 'needs-setup', 'message': 'Transcribing on this Mac needs a one-time setup.'}), \
             patch.object(server, 'start_job', lambda fn, req: self.fail('must not start')):
            server.handoff_tick()
        self.assertEqual(self.status(folder)['state'], 'error')
        self.assertIn('Captions tab', self.status(folder)['message'])

    def test_a_failed_or_cancelled_job_is_reported(self):
        folder = self.request()
        with patch.object(server, 'start_job', lambda fn, req: (server.JOBS.__setitem__('k', {'state': 'running'}), {'job': 'k'})[1]):
            server.handoff_tick()
        server.JOBS['k'].update(state='error', message='Finish the captions setup first.')
        server.handoff_tick()
        self.assertEqual((self.status(folder)['state'], self.status(folder)['message']), ('error', 'Finish the captions setup first.'))

    def write_request(self, folder, text, age=0):
        (folder / 'request.json').write_text(text, encoding='utf-8')
        if age:
            old = time.time() - age
            os.utime(folder / 'request.json', (old, old))

    def test_a_request_still_being_written_is_tried_again(self):
        # UXP makes request.json, then writes it: the watcher can see it empty, or half written.
        started = []
        fake_start = lambda fn, req: (started.append(req), server.JOBS.__setitem__('k', {'state': 'running'}), {'job': 'k'})[2]
        for partial in ('', '{"from": "prem'):
            with self.subTest(partial=partial):
                folder = self.request('pr-' + str(len(partial)))
                good = (folder / 'request.json').read_text(encoding='utf-8')
                self.write_request(folder, partial)
                with patch.object(server, 'start_job', fake_start):
                    server.handoff_tick()
                    self.assertFalse((folder / 'status.json').exists(), 'no error while it is new')
                    self.write_request(folder, good)
                    server.handoff_tick()
                self.assertEqual(self.status(folder)['state'], 'working')
                server.JOBS.clear()
                server.HANDOFF_JOBS.clear()
        self.assertEqual(len(started), 2)

    def test_an_old_unreadable_request_errors_and_starts_once_it_can_be_read(self):
        folder = self.request()
        good = (folder / 'request.json').read_text(encoding='utf-8')
        self.write_request(folder, '', age=server.HANDOFF_SETTLE + 5)
        started = []
        with patch.object(server, 'start_job', lambda fn, req: (started.append(req), server.JOBS.__setitem__('k', {'state': 'running'}), {'job': 'k'})[2]):
            server.handoff_tick()
            self.assertEqual(self.status(folder)['state'], 'error')
            self.assertIn('couldn’t be read', self.status(folder)['message'])
            server.handoff_tick()   # still unreadable: the error stays, written once
            self.assertEqual(self.status(folder)['state'], 'error')
            self.write_request(folder, good)
            server.handoff_tick()
        self.assertEqual(self.status(folder)['state'], 'working')
        self.assertEqual(len(started), 1)

    def test_other_errors_are_never_retried(self):
        folder = self.request(start=30, end=10)
        with patch.object(server, 'start_job', lambda fn, req: self.fail('must not start')):
            server.handoff_tick()
            self.assertIn('start and end', self.status(folder)['message'])
            self.write_request(folder, (folder / 'request.json').read_text(encoding='utf-8'))
            server.handoff_tick()
        self.assertNotIn('unreadable', self.status(folder))

    def test_old_handoff_folders_are_cleared_away(self):
        folder = self.request()
        (folder / 'status.json').write_text('{"state": "done"}', encoding='utf-8')
        old = time.time() - server.HANDOFF_KEEP - 60
        import os
        os.utime(folder, (old, old))
        server.handoff_tick()
        self.assertFalse(folder.exists())

    def test_the_job_cuts_the_part_and_transcribes_it_under_the_timeline_name(self):
        folder = self.request()
        req = server.handoff_request(folder)
        calls = []

        def fake_run(job, args, env=None):
            calls.append(args)
            Path(args[-1]).write_bytes(b'RIFF')
            return ''

        prepared = {}
        with patch.object(server, 'run', fake_run), \
             patch.object(server.lyrics, 'prepare', lambda job, r, run, p, extra=(): prepared.update(r=r, extra=list(extra))), \
             patch.object(server, 'destination', lambda: Path(self.tmp.name) / 'Library'):
            server.premiere_job({'state': 'running'}, req)
        cut = calls[0]
        self.assertEqual(cut[cut.index('-ss') + 1], '12.5000')
        self.assertEqual(cut[cut.index('-t') + 1], '27.5000')
        self.assertEqual(prepared['r']['source'], str(folder / 'cut' / 'Sunday.wav'))
        self.assertEqual(prepared['r']['lead'], 0)
        extra = prepared['extra']
        self.assertIn('--title=Sunday', extra)
        self.assertTrue(extra[extra.index('--captions-dir') + 1].endswith(str(Path('Library') / 'Sunday' / 'Captions')), extra)


if __name__ == '__main__':
    unittest.main()
