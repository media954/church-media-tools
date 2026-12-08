import os, sys, unittest
sys.path.insert(0, os.path.dirname(__file__))
import server, progress


class ActivityTests(unittest.TestCase):
    def test_steps_in_plain_words(self):
        cases = {
            '[youtube] abc123: Downloading webpage\n': 'Talking to YouTube',
            '[TikTok] 7300: Downloading video\n': 'Talking to TikTok',
            '[generic] page: Extracting information\n': 'Talking to the website',
            '[info] abc123: Downloading 1 format(s): 137+140\n': 'Choosing the best quality',
            '[hlsnative] Total fragments: 48\n': 'Downloading in 48 pieces',
            '[Merger] Merging formats into "x.mp4"\n': 'Joining the video and audio',
            '[ExtractAudio] Destination: x.mp3\n': 'Extracting the audio',
            '[FixupM3u8] Fixing MPEG-TS in MP4 container\n': 'Tidying up the file',
        }
        for line, text in cases.items():
            self.assertEqual(server.activity(line), text, line)

    def test_ordinary_lines_say_nothing(self):
        for line in ['[download] Destination: x.mp4\n', 'Deleting original file x.webm\n', '[download] 100% of 3MiB\n']:
            self.assertIsNone(server.activity(line), line)

    def test_transfer_detail(self):
        detail = server.transfer_detail('VFPROGRESS 137 12400000 80000000 NA avc1.640028 none 3100000'.split())
        self.assertEqual(detail, 'Video track · 12.4 of 80.0 MB · 3.1 MB/s')
        detail = server.transfer_detail('VFPROGRESS 140 500000 NA 6100000 none mp4a.40.2 NA'.split())
        self.assertEqual(detail, 'Audio track · 500 KB of 6.1 MB')
        self.assertEqual(server.transfer_detail('VFPROGRESS 18 2000000 NA NA avc1 mp4a 1000000'.split()), '2.0 MB · 1.0 MB/s')
        self.assertIsNone(server.transfer_detail('VFPROGRESS 18 NA NA NA'.split()))

    def test_new_phase_clears_detail(self):
        job = {'detail': 'Video track'}
        progress.phase(job, 0, 50, 'Processing')
        self.assertNotIn('detail', job)

    def test_run_sets_detail_from_output(self):
        job = {}
        script = ("print('[youtube] abc: Downloading webpage');"
                  "print('VFPROGRESS 137 1000000 4000000 NA avc1 none 2000000')")
        server.run(job, [sys.executable, '-c', script])
        self.assertEqual(job['stage'], 'Downloading')
        self.assertEqual(job['detail'], 'Video track · 1.0 of 4.0 MB · 2.0 MB/s')


class AccentTests(unittest.TestCase):
    def test_accent_is_saved_and_checked(self):
        import tempfile, pathlib
        from unittest import mock
        with tempfile.TemporaryDirectory() as folder:
            with mock.patch.object(server, 'PREFERENCES', pathlib.Path(folder) / 'preferences.json'):
                self.assertEqual(server.save_preferences({'accent': 'mint'})['accent'], 'mint')
                self.assertEqual(server.preferences()['accent'], 'mint')
                with self.assertRaises(ValueError):
                    server.save_preferences({'accent': 'red'})


if __name__ == '__main__':
    unittest.main()
