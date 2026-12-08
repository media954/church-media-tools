import os, tempfile, unittest
from pathlib import Path
from unittest import mock

os.environ['VF_STORAGE'] = tempfile.mkdtemp()
import server


class ExplainTests(unittest.TestCase):
    def setUp(self):
        server.PREFERENCES = Path(tempfile.mkdtemp()) / 'preferences.json'

    def says(self, raw, words):
        self.assertIn(words, server.explain(raw))

    def test_common_failures_in_plain_words(self):
        self.says('ERROR: [youtube] abc: Private video. Sign in if you have been granted access', 'This video is private')
        self.says('ERROR: [youtube] abc: Sign in to confirm your age.', 'age-restricted')
        self.says('ERROR: [youtube] abc: Sign in to confirm you’re not a bot.', 'not a bot')
        self.says('ERROR: [instagram] x: Requested content is not available, rate-limit reached or login required', 'signed-in account')
        self.says('ERROR: [youtube] abc: Video unavailable. This video has been removed by the uploader', 'unavailable')
        self.says('ERROR: [youtube] abc: The uploader has not made this video available in your country', 'your country')
        self.says('ERROR: unable to download video data: HTTP Error 429: Too Many Requests', 'limiting downloads')
        self.says('ERROR: Unsupported URL: https://www.youtube.com/feed/library', 'isn’t a video page')
        self.says('ERROR: [youtube] abc: Unable to extract nsig function code; please report this issue', 'Update the download engine')
        self.says('ERROR: [Errno 28] No space left on device', 'out of storage')
        self.says('ERROR: Unable to download webpage: <urlopen error timed out>', 'connection dropped')

    def test_sign_in_advice_follows_the_setting(self):
        self.says('ERROR: Private video', 'Turn on Sign in with your browser')
        server.save_preferences({'cookies': 'chrome'})
        self.says('ERROR: Private video', 'using your Chrome sign-in')
        self.says('ERROR: could not find chrome cookies database in "/x"', 'couldn’t read your Chrome sign-in')
        server.save_preferences({'cookies': 'safari'})
        self.says('ERROR: [Errno 1] Operation not permitted: Cookies.binarycookies', 'Full Disk Access')

    def test_normal_output_does_not_mislead(self):
        raw = '[download] Destination: media.mp4\nDeleting original file media.f137.mp4 (pass -k to keep)\nERROR: Private video'
        self.says(raw, 'private')
        self.assertEqual(server.explain('Could not save this source as MP4 at the selected quality.'),
                         'Could not save this source as MP4 at the selected quality.')
        self.says('ERROR: something nobody has seen before', 'something nobody has seen before')

    def test_cookie_preference(self):
        self.assertEqual(server.cookie_args(), [])
        server.save_preferences({'cookies': 'firefox'})
        self.assertEqual(server.cookie_args(), ['--cookies-from-browser', 'firefox'])
        self.assertIn('--cookies-from-browser', server.base())
        with self.assertRaises(ValueError):
            server.save_preferences({'cookies': 'netscape'})
        with self.assertRaises(ValueError):
            server.save_preferences({'level': 'yes'})


class RetryTests(unittest.TestCase):
    def test_retries_dropped_connection_then_succeeds(self):
        calls = []
        def run(job, args):
            calls.append(args)
            if len(calls) < 3:
                raise RuntimeError('[download] 40%\nERROR: Got error: The read operation timed out')
            return 'ok'
        with mock.patch.object(server, 'run', run), mock.patch.object(server.time, 'sleep'):
            self.assertEqual(server.run_with_retry({}, ['yt']), 'ok')
        self.assertEqual(len(calls), 3)

    def test_other_errors_are_not_retried(self):
        calls = []
        def run(job, args):
            calls.append(args)
            raise RuntimeError('WARNING: timed out, retrying fragment\nERROR: Private video')
        with mock.patch.object(server, 'run', run), mock.patch.object(server.time, 'sleep'):
            with self.assertRaises(RuntimeError):
                server.run_with_retry({}, ['yt'])
        self.assertEqual(len(calls), 1)


class LinkTests(unittest.TestCase):
    def test_finds_supported_links_only(self):
        text = ('Sunday: https://www.youtube.com/watch?v=a1, and https://youtu.be/b2.\n'
                'https://example.com/x https://www.tiktok.com/@c/video/3 http://youtube.com/insecure '
                'https://www.youtube.com/watch?v=a1')
        self.assertEqual(server.links_in(text), ['https://www.youtube.com/watch?v=a1', 'https://youtu.be/b2',
                                                 'https://www.tiktok.com/@c/video/3'])
        self.assertEqual(len(server.links_in(' '.join(f'https://youtu.be/{i}' for i in range(30)))), 20)

    def test_clipboard_returns_links_not_text(self):
        result = mock.Mock(stdout='my password is hunter2 https://youtu.be/x')
        with mock.patch.object(server.subprocess, 'run', return_value=result):
            self.assertEqual(server.clipboard_links(), ['https://youtu.be/x'])


class LevelTests(unittest.TestCase):
    def test_video_copies_picture_and_levels_audio(self):
        args = server.level_args('mp4', 'best')
        self.assertEqual(args[:4], ['-map', '0:v:0', '-c:v', 'copy'])
        self.assertIn(server.LOUDNESS, args)
        self.assertEqual(args[args.index('-c:a') + 1], 'aac')

    def test_audio_keeps_its_format(self):
        mp3 = server.level_args('mp3', '192')
        self.assertIn('-vn', mp3)
        self.assertEqual(mp3[mp3.index('-c:a'):mp3.index('-c:a') + 4], ['-c:a', 'libmp3lame', '-b:a', '192k'])
        self.assertIn('pcm_s24le', server.level_args('wav', 'best'))
        self.assertIn('pcm_s24le', server.level_args('mov', 'best'))


class BatchTests(unittest.TestCase):
    def setUp(self):
        out = Path(tempfile.mkdtemp())
        server.PREFERENCES = Path(tempfile.mkdtemp()) / 'preferences.json'
        server.save_preferences({'destination': str(out)})

    def test_each_link_downloaded_and_failures_kept_separate(self):
        seen = []
        def metadata(job, req):
            if 'bad' in req['url']:
                raise RuntimeError('ERROR: Private video')
            job['result'] = {'title': 'Song ' + req['url'][-1], 'site': 'Youtube', 'duration': 60}
        def download(job, req):
            seen.append(req)
            self.assertGreaterEqual(job['percent'], 0)
            job['file'] = '/out/' + req['title']
            job['result'] = {'warnings': []}
            job['percent'] = 100
        job = {'percent': 0}
        with mock.patch.object(server, 'metadata', metadata), mock.patch.object(server, 'download', download):
            server.download_batch(job, {'urls': ['https://youtu.be/1', 'https://youtu.be/bad', 'https://youtu.be/3'],
                                        'kind': 'mp3', 'quality': '320', 'level': True})
        self.assertEqual([i['state'] for i in job['items']], ['done', 'failed', 'done'])
        self.assertIn('private', job['items'][1]['error'])
        self.assertEqual(job['summary'], 'Saved 2 of 3.')
        self.assertEqual([r['end'] for r in seen], [60, 60])
        self.assertTrue(all(r['level'] is True and r['kind'] == 'mp3' for r in seen))

    def test_all_failing_is_an_error(self):
        with mock.patch.object(server, 'metadata', side_effect=RuntimeError('ERROR: Video unavailable')):
            with self.assertRaisesRegex(RuntimeError, 'None of the links'):
                server.download_batch({}, {'urls': ['https://youtu.be/1'], 'kind': 'mp4', 'quality': 'best'})

    def test_progress_is_shared_between_links(self):
        import progress
        job = {}
        job['scale'] = (50, 25)
        progress.phase(job, 0, 100)
        self.assertEqual(job['span'], (50.0, 75.0))
        progress.fraction(job, 0.5)
        self.assertEqual(job['percent'], 62.5)


if __name__ == '__main__':
    unittest.main()
