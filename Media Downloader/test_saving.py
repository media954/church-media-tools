import json, os, tempfile, unittest
from pathlib import Path
from unittest import mock

os.environ['VF_STORAGE'] = tempfile.mkdtemp()
import server


class SavingTests(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.final = self.dir / 'work.mp4'
        self.final.write_bytes(b'video' * 1000)
        self.out = self.dir / 'out'
        self.out.mkdir()
        self.job = {}

    def publish(self, **kw):
        return server.publish_file(self.job, self.final, self.out, 'Song', **kw)

    def test_saves_under_title_and_leaves_no_temp_file(self):
        target = self.publish()
        self.assertEqual(target.name, 'VF - Song.mp4')
        self.assertEqual(target.read_bytes(), self.final.read_bytes())
        self.assertEqual(sorted(p.name for p in self.out.iterdir()), ['VF - Song.mp4'])

    def test_never_replaces_an_existing_file(self):
        (self.out / 'VF - Song.mp4').write_bytes(b'old')
        target = self.publish()
        self.assertEqual(target.name, 'VF - Song (2).mp4')
        self.assertEqual((self.out / 'VF - Song.mp4').read_bytes(), b'old')

    def test_skips_a_name_whose_captions_exist(self):
        (self.out / 'VF - Song.srt').write_text('old captions')
        self.assertEqual(self.publish(with_captions=True).name, 'VF - Song (2).mp4')

    def test_works_on_drives_without_hard_links(self):
        (self.out / 'VF - Song.mp4').write_bytes(b'old')
        with mock.patch('os.link', side_effect=OSError('not supported')):
            target = self.publish()
        self.assertEqual(target.name, 'VF - Song (2).mp4')
        self.assertEqual(target.read_bytes(), self.final.read_bytes())
        self.assertEqual((self.out / 'VF - Song.mp4').read_bytes(), b'old')
        self.assertEqual(len(list(self.out.iterdir())), 2)

    def test_cancel_leaves_nothing_behind(self):
        self.job['cancel'] = True
        with self.assertRaises(InterruptedError):
            self.publish()
        self.assertEqual(list(self.out.iterdir()), [])

    def test_check_destination_rejects_missing_folder(self):
        with self.assertRaises(ValueError):
            server.check_destination(self.dir / 'missing')
        server.check_destination(self.out)
        self.assertEqual(list(self.out.iterdir()), [])


class HistoryTests(unittest.TestCase):
    def setUp(self):
        server.HISTORY = Path(tempfile.mkdtemp()) / 'history.json'

    def test_newest_first(self):
        server.add_history({'title': 'one'})
        server.add_history({'title': 'two'})
        self.assertEqual([r['title'] for r in server.history_records()], ['two', 'one'])

    def test_damaged_history_is_kept_aside(self):
        server.HISTORY.write_text('{not json')
        server.add_history({'title': 'new'})
        self.assertEqual(server.history_records(), [{'title': 'new'}])
        damaged = list(server.HISTORY.parent.glob('history.damaged-*.json'))
        self.assertEqual(len(damaged), 1)
        self.assertEqual(damaged[0].read_text(), '{not json')

    def test_keeps_200(self):
        server.HISTORY.write_text(json.dumps([{'n': i} for i in range(200)]))
        server.add_history({'n': 'new'})
        records = server.history_records()
        self.assertEqual(len(records), 200)
        self.assertEqual(records[0], {'n': 'new'})


class FrameTests(unittest.TestCase):
    def test_older_frame_request_stops_early(self):
        import sys, time
        slow = [sys.executable, '-c', 'import time; time.sleep(20)']
        started = time.time()
        with self.assertRaisesRegex(ValueError, 'newer position'):
            server.frame_image(slow, stale=lambda: time.time() - started > 0.3)
        self.assertLess(time.time() - started, 5)


if __name__ == '__main__':
    unittest.main()
