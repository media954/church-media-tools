"""Issue #2 workflow: YouTube subtitles, choosing a recording, and the two editor files.

Runs anywhere (no FFmpeg, no speech model): media and yt-dlp are simulated, subtitle tracks are
small saved samples, and every folder is temporary. Native drag-and-drop and real YouTube
downloads still need checking in the Mac app.
"""
import json, os, string, subprocess, sys, tempfile, unittest
from pathlib import Path
from unittest.mock import patch

import server
import caption_tracks as ct
import transcript_export as tx

SCRIPTS = server.SCRIPTS

# YouTube's rolling automatic captions (WebVTT): a line holding one space, word stamps, 10 ms
# "settle" cues, and each line shown again above the next. "amen amen" really is said twice.
ROLLING_VTT = """WEBVTT
Kind: captions
Language: en

00:00:01.000 --> 00:00:03.000 align:start position:0%

welcome<00:00:01.400><c> to</c><00:00:01.700><c> church</c>

00:00:03.000 --> 00:00:03.010 align:start position:0%
welcome to church


00:00:03.010 --> 00:00:05.000 align:start position:0%
welcome to church
amen<00:00:03.800><c> amen</c>

00:00:05.000 --> 00:00:05.010 align:start position:0%
amen amen


00:00:05.010 --> 00:00:07.000 align:start position:0%
amen amen
amen<00:00:05.600><c> amen</c>
"""

UPLOADED_SRT = """1
00:00:01,000 --> 00:00:03,500
Grace &amp; <i>peace</i>
to you

2
00:00:04,000 --> 00:00:06,000
Amen.

3
00:00:06,500 --> 00:00:08,000
Amen.
"""

AUTO_JSON3 = {'events': [
    {'tStartMs': 0, 'dDurationMs': 4000, 'wWinId': 1,
     'segs': [{'utf8': 'God'}, {'utf8': ' is', 'tOffsetMs': 400}, {'utf8': ' good', 'tOffsetMs': 800}]},
    {'tStartMs': 1500, 'wWinId': 1, 'aAppend': 1, 'segs': [{'utf8': '\n'}]},
    {'tStartMs': 1500, 'dDurationMs': 3000, 'wWinId': 1,
     'segs': [{'utf8': 'all'}, {'utf8': ' the', 'tOffsetMs': 300}, {'utf8': ' time', 'tOffsetMs': 600}]},
]}


class Temp(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, text):
        path = self.dir / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
        return path


class TrackTests(Temp):
    def test_rolling_auto_captions_lose_repeats_but_keep_real_ones(self):
        cues, precision = ct.read_track(self.write('t.en.vtt', ROLLING_VTT))
        self.assertEqual(precision, 'word')
        self.assertEqual([c['text'] for c in cues], ['welcome to church', 'amen amen', 'amen amen'])
        self.assertEqual([(w['word'], w['start'], w['end']) for w in cues[0]['words']],
                         [('welcome', 1.0, 1.4), ('to', 1.4, 1.7), ('church', 1.7, 3.0)])
        self.assertEqual(cues[2]['words'][1]['start'], 5.6)

    def test_youtube_one_space_lines(self):
        # As YouTube serves it: the "blank" line inside each cue holds one space (chr(32), spelled out
        # so no editor strips it).
        sp = chr(32)
        text = '\n'.join(['WEBVTT', '', '00:00:01.000 --> 00:00:03.000 align:start position:0%', sp,
                          'welcome<00:00:01.400><c> to</c><00:00:01.700><c> church</c>', '',
                          '00:00:03.000 --> 00:00:03.010 align:start position:0%', 'welcome to church', sp, '',
                          '00:00:03.010 --> 00:00:05.000 align:start position:0%', 'welcome to church',
                          'amen<00:00:03.800><c> amen</c>', ''])
        cues, precision = ct.read_track(self.write('t.en.vtt', text))
        self.assertEqual((precision, [c['text'] for c in cues]), ('word', ['welcome to church', 'amen amen']))

    def test_json3_word_offsets_and_line_breaks(self):
        cues, precision = ct.read_track(self.write('t.en.json3', json.dumps(AUTO_JSON3)))
        self.assertEqual(precision, 'word')
        self.assertEqual([c['text'] for c in cues], ['God is good', 'all the time'])
        # Overlapping display windows are trimmed so one caption ends as the next begins.
        self.assertEqual(cues[0]['end'], 1.5)
        self.assertEqual([w['start'] for w in cues[1]['words']], [1.5, 1.8, 2.1])

    def test_uploaded_captions_are_cue_timed_with_entities_and_lines_joined(self):
        cues, precision = ct.read_track(self.write('t.en.srt', UPLOADED_SRT))
        self.assertEqual(precision, 'cue')
        self.assertEqual(cues[0]['text'], 'Grace & peace to you')
        self.assertNotIn('words', cues[0])
        self.assertEqual([c['text'] for c in cues[1:]], ['Amen.', 'Amen.'])   # said twice, kept twice

    def test_unstamped_line_of_several_words_means_cue_timing_only(self):
        text = ROLLING_VTT + '\n00:00:07.000 --> 00:00:09.000\nnew words without stamps\n'
        cues, precision = ct.read_track(self.write('t.en.vtt', text))
        self.assertEqual(precision, 'cue')
        self.assertTrue(all('words' not in c for c in cues))

    def test_one_file_is_chosen_the_same_way_every_time(self):
        for name in ('track.en.srt', 'track.en.vtt', 'track.en-GB.json3'):
            self.write('subs/' + name, 'x')
        self.assertEqual(ct.pick_track(self.dir / 'subs', 'en').name, 'track.en.vtt')
        self.write('subs/track.en.json3', '{}')
        self.assertEqual(ct.pick_track(self.dir / 'subs', 'en').name, 'track.en.json3')
        with self.assertRaises(ValueError):
            ct.pick_track(self.dir / 'subs', 'fr')

    def test_clip_rebases_once(self):
        cues = [{'start': 1810.0, 'end': 1815.0, 'text': 'here it is',
                 'words': [{'word': 'here', 'start': 1812.5, 'end': 1813.0},
                           {'word': 'it', 'start': 1813.0, 'end': 1813.5},
                           {'word': 'is', 'start': 1813.5, 'end': 1815.0}]}]
        out = ct.clip(cues, 1800, 1900)
        self.assertEqual(out[0]['start'], 10.0)
        self.assertEqual(out[0]['words'][0]['start'], 12.5)


def run_prepare(source, *extra):
    done = subprocess.run([sys.executable, str(SCRIPTS / 'prepare_lyrics.py'), str(source), *map(str, extra)],
                          capture_output=True, text=True, encoding='utf-8', env=dict(os.environ, PYTHONIOENCODING='utf-8'))
    lines = [l for l in done.stdout.splitlines() if l.startswith('VFRESULT ')]
    return done, (json.loads(lines[0][9:]) if lines else None)


class RunTests(Temp):
    def subtitle_run(self, track, info, title='Sunday Service', origin=None, duration=60, lead=0.5, captions=None):
        media = self.write('Media/recording.mp3', '')
        return run_prepare(media, '--lead', lead, '--track', track, '--track-info', json.dumps(info),
                           '--origin', json.dumps(origin or {}), '--captions-dir', captions or self.dir / 'Captions',
                           '--title', title, '--duration', duration)

    def test_mp3_with_uploaded_captions(self):
        track = self.write('track.en.srt', UPLOADED_SRT)
        done, result = self.subtitle_run(track, {'kind': 'youtube-uploaded', 'language': 'en', 'name': 'English'},
                                         origin={'url': 'https://www.youtube.com/watch?v=abc123', 'video_id': 'abc123'})
        self.assertEqual(done.returncode, 0, done.stderr)
        share, srt = Path(result['files']['share']), Path(result['files']['srt'])
        premiere = Path(result['files']['premiere'])
        self.assertEqual(premiere.name, '01 - PREMIERE CAPTIONS - Sunday Service.json')
        self.assertEqual(srt.name, '02 - CAPTIONS SRT - Sunday Service.srt')
        self.assertEqual(share.name, '03 - SEND FOR SHORTS - Sunday Service.json')
        self.assertEqual(share.parent.name, 'Run 001')
        # The Premiere file and the Send for shorts file are the same transcript.
        self.assertEqual(premiere.read_text(encoding='utf-8'), share.read_text(encoding='utf-8'))
        # Only the three purpose-named files sit in the run; the rest is for review.
        self.assertEqual(sorted(p.name for p in share.parent.iterdir() if p.is_file()),
                         sorted([premiere.name, srt.name, share.name]))
        notes = (share.parent / 'Source and Review' / 'START HERE.txt').read_text(encoding='utf-8')
        self.assertIn('whole-caption timings only', notes)
        self.assertIn(premiere.name, notes)
        doc = json.loads(share.read_text(encoding='utf-8'))
        self.assertEqual((doc['schema_version'], doc['language'], doc['timing_precision']), (1, 'en', 'cue'))
        self.assertEqual(doc['transcript']['kind'], 'youtube-uploaded')
        self.assertEqual(doc['source']['video_id'], 'abc123')
        self.assertEqual(doc['cues'][0], {'index': 1, 'start': 1.0, 'end': 3.5, 'text': 'Grace & peace to you',
                                          'source_start': 1.0, 'source_end': 3.5})
        self.assertNotIn(str(self.dir), share.read_text(encoding='utf-8'))   # no local paths in the shared file
        text = srt.read_text(encoding='utf-8')
        # Shown 0.5 s early for reading; the transcript keeps the spoken times.
        self.assertIn('1\n00:00:00,500 --> 00:00:03,500\nGrace & peace to you', text)
        self.assertIn('3\n00:00:06,000 --> 00:00:08,000\nAmen.', text)

    def test_cue_only_track_needs_no_speech_model(self):
        # Run with an interpreter that has no mlx_whisper and no models: it still succeeds.
        track = self.write('track.en.srt', UPLOADED_SRT)
        done, result = self.subtitle_run(track, {'kind': 'youtube-uploaded', 'language': 'en'})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertNotIn('Transcribing', done.stdout)

    def test_mp4_with_rolling_auto_captions_gives_word_highlight_data(self):
        track = self.write('track.en.vtt', ROLLING_VTT)
        done, result = self.subtitle_run(track, {'kind': 'youtube-auto', 'language': 'en'}, title='Youth Night', lead=0)
        self.assertEqual(done.returncode, 0, done.stderr)
        doc = json.loads(Path(result['files']['share']).read_text(encoding='utf-8'))
        self.assertEqual(doc['timing_precision'], 'word')
        self.assertEqual([c['text'] for c in doc['cues']], ['welcome to church', 'amen amen', 'amen amen'])
        # The same shape Import Word Highlight Captions.jsx reads: cues[].words[] with word/start/end,
        # one word each, starts never going backwards.
        words = [w for c in doc['cues'] for w in c['words']]
        self.assertTrue(all(set(w) == {'word', 'start', 'end'} and ' ' not in w['word'] and w['end'] >= w['start'] for w in words))
        self.assertEqual([w['start'] for w in words], sorted(w['start'] for w in words))
        grouped = json.loads((Path(result['review_folder']) / 'grouped-timings.json').read_text(encoding='utf-8'))
        self.assertTrue(all(c['words'] for c in grouped['cues']))

    def test_excerpt_with_offset(self):
        # A cue 12.5 s into an excerpt that starts 1,800 s into the livestream is at 1,812.5 s there.
        track = self.write('track.en.srt', '1\n00:30:12,500 --> 00:30:15,000\nHere is the point\n')
        done, result = self.subtitle_run(track, {'kind': 'youtube-uploaded', 'language': 'en', 'basis': 'source'},
                                         origin={'url': 'https://youtu.be/abc123', 'source_in_point': 1800, 'in_point_exact': False},
                                         duration=120, lead=0)
        self.assertEqual(done.returncode, 0, done.stderr)
        doc = json.loads(Path(result['files']['share']).read_text(encoding='utf-8'))
        cue = doc['cues'][0]
        self.assertEqual((cue['start'], cue['source_start']), (12.5, 1812.5))
        self.assertEqual(doc['time_origin']['source_in_point_seconds'], 1800)
        self.assertIn('keyframe', doc['time_origin']['note'])
        self.assertIn('00:00:12,500 --> 00:00:15,000', Path(result['files']['srt']).read_text(encoding='utf-8'))

    def test_two_runs_with_the_same_title_keep_both(self):
        track = self.write('track.en.srt', UPLOADED_SRT)
        first = self.subtitle_run(track, {'kind': 'youtube-uploaded'})[1]
        second = self.subtitle_run(track, {'kind': 'youtube-uploaded'}, lead=0)[1]
        self.assertEqual([Path(first['folder']).name, Path(second['folder']).name], ['Run 001', 'Run 002'])
        self.assertTrue(Path(first['files']['share']).is_file() and Path(second['files']['share']).is_file())
        self.assertNotEqual(Path(first['files']['srt']).read_text(), Path(second['files']['srt']).read_text())

    def test_a_failed_run_leaves_nothing_behind(self):
        track = self.write('track.en.srt', '1\n00:10:00,000 --> 00:10:02,000\nOutside this recording\n')
        done, result = self.subtitle_run(track, {'kind': 'youtube-uploaded'}, duration=30)
        self.assertNotEqual(done.returncode, 0)
        self.assertIsNone(result)
        self.assertEqual(list((self.dir / 'Captions').iterdir()), [])


class NameTests(Temp):
    def test_safe_names(self):
        self.assertEqual(tx.safe_name('Faith: Part 1/2?'), 'Faith- Part 1-2-')
        self.assertEqual(tx.safe_name('CON'), '_CON')
        self.assertEqual(tx.safe_name('  ...  '), 'Recording')
        self.assertLessEqual(len(tx.safe_name('é' * 300).encode()), 120)

    def test_recording_folders(self):
        home = server.recording_folder(self.dir, 'Sunday: Live', 'abc123')
        self.assertEqual(home.name, 'Sunday- Live [abc123]')
        self.assertTrue((home / 'Media').is_dir())
        self.assertEqual(server.recording_folder(self.dir, 'Sunday: Live', 'abc123'), home)


class ServerTests(Temp):
    def setUp(self):
        super().setUp()
        self.storage = self.dir / 'storage'
        self.storage.mkdir()
        self.patches = [patch.object(server, 'PREFERENCES', self.storage / 'preferences.json'),
                        patch.object(server, 'STORAGE', self.storage), patch.object(server, 'OUTPUT', self.dir / 'Downloads'),
                        patch.object(server, 'HISTORY', self.storage / 'history.json')]
        for p in self.patches:
            p.start()
        (self.dir / 'Downloads').mkdir()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()
        super().tearDown()

    # ----- Download: the recording is kept even when its subtitles fail -----
    def fake_run(self, subtitles):
        def run(job, args, env=None, **_):
            if '--skip-download' in args and ('--write-subs' in args or '--write-auto-subs' in args):
                folder = Path(args[args.index('-o') + 1]).parent
                return subtitles(folder)
            if '-m' in args and 'yt_dlp' in args:
                template = Path(args[args.index('-o') + 1])
                (template.parent / 'media.mp3').write_bytes(b'audio')
                job['selected_source'] = {'title': 'Sunday Service', 'id': 'abc123', 'acodec': 'mp3'}
                return ''
            if any('ffprobe' in str(a) for a in args):
                return json.dumps({'format': {'duration': '120.0'}, 'streams': [{'codec_type': 'audio'}]})
            raise AssertionError(args)
        return run

    def download(self, subtitles, **request):
        req = dict(url='https://www.youtube.com/watch?v=abc123', start=0, end=120, duration=120, kind='mp3',
                   quality='320', subtitle='Uploaded|en', title='Sunday Service', **request)
        job = {}
        with patch.object(server, 'run', side_effect=self.fake_run(subtitles)), \
                patch.object(server, 'run_with_retry', side_effect=self.fake_run(subtitles)):
            server.download(job, req)
        return job

    def test_subtitle_failure_keeps_the_saved_recording(self):
        def fail(folder):
            raise RuntimeError('ERROR: Unable to download subtitles: HTTP Error 404: Not Found')
        job = self.download(fail)
        media = Path(job['file'])
        self.assertTrue(media.is_file())
        self.assertEqual(media.parent, self.dir / 'Downloads' / 'Media Tools Outputs' / 'Sunday Service [abc123]' / 'Media')
        self.assertIn('subtitles couldn’t be fetched', job['result']['warnings'][0])
        self.assertIn('later from Captions', job['result']['warnings'][0])
        record = json.loads(server.HISTORY.read_text())[0]
        self.assertEqual(record['file'], str(media))
        self.assertNotIn('captions', record)

    def test_subtitles_are_saved_beside_the_recording(self):
        def write(folder):
            folder.mkdir(parents=True, exist_ok=True)
            (folder / 'track.en.srt').write_text(UPLOADED_SRT, encoding='utf-8')
            (folder / 'track.en.vtt').write_text(ROLLING_VTT, encoding='utf-8')
            return ''
        job = self.download(write)
        captions = job['result']['captions']
        self.assertTrue(captions['raw'].endswith('Sunday Service.youtube-uploaded.en.vtt'))
        self.assertTrue(Path(captions['srt']).is_file() and Path(captions['raw']).is_file())
        self.assertEqual(json.loads(server.HISTORY.read_text())[0]['captions'], captions)

    def test_section_subtitles_are_cut_but_the_original_track_is_kept(self):
        def write(folder):
            folder.mkdir(parents=True, exist_ok=True)
            (folder / 'track.en.srt').write_text('1\n00:30:12,500 --> 00:30:15,000\nHere is the point\n', encoding='utf-8')
            return ''
        job = {}
        req = dict(url='https://www.youtube.com/watch?v=abc123', start=1800, end=1920, duration=3600, kind='mp3',
                   quality='320', subtitle='Uploaded|en', title='Sunday Service')
        def run(job_, args, env=None, **_):
            if '--dump-single-json' in args:
                return json.dumps({'title': 'Sunday Service', 'id': 'abc123', 'url': 'x', 'acodec': 'mp3', 'ext': 'm4a'})
            if args and str(args[0]).endswith('ffmpeg'):
                Path(args[-1]).write_bytes(b'audio'); return ''
            return self.fake_run(write)(job_, args, env)
        with patch.object(server, 'run', side_effect=run), patch.object(server, 'run_with_retry', side_effect=run):
            server.download(job, req)
        record = json.loads(server.HISTORY.read_text())[0]
        self.assertEqual(record['section'], {'start': 1800, 'end': 1920, 'exact': True})
        self.assertIn('00:00:12,500 --> 00:00:15,000', Path(record['captions']['srt']).read_text(encoding='utf-8'))
        self.assertIn('00:30:12,500', Path(record['captions']['raw']).read_text(encoding='utf-8'))
        self.assertEqual(server.origin_for(record)['source_in_point'], 1800)

    # ----- Choosing a recording -----
    def test_unicode_name_with_spaces_from_picker_or_drop(self):
        song = self.write('Lösungen/Grâce et paix – Live (2).m4a', 'x')
        found = server.describe_source(str(song))
        self.assertEqual((found['name'], found['kind'], found['youtube']), ('Grâce et paix – Live (2).m4a', 'audio', False))

    def test_sources_that_cant_be_used_say_why(self):
        notes = self.write('notes.txt', 'x')
        cases = [(str(notes), 'isn’t an audio or video file'), (str(self.dir), 'is a folder'),
                 (str(self.dir / 'gone.mp3'), 'moved or deleted'), ('song.mp3', 'file itself')]
        if os.name == 'nt':
            free = next(d for d in string.ascii_uppercase[::-1] if not Path(f'{d}:\\').exists())
            cases.append((f'{free}:\\Sermons\\week 1.mp3', f'drive “{free}:”'))
        else:
            cases.append(('/Volumes/No Such Drive/week 1.mp3', 'drive “No Such Drive”'))
        for path, reason in cases:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, reason):
                server.describe_source(path)

    def test_latest_download_skips_files_that_are_gone(self):
        kept = self.write('kept.mp3', 'x')
        server.HISTORY.write_text(json.dumps([{'file': str(self.dir / 'deleted.mp4'), 'title': 'Gone'},
                                              {'file': str(kept), 'title': 'Kept'}]))
        with patch.object(server.lyrics, 'status', return_value={'state': 'needs-setup'}):
            state = server.lyrics_state()
        self.assertEqual(state['latest'], {'file': str(kept), 'title': 'Kept', 'name': 'kept.mp3'})

    def test_older_history_item_with_saved_srt(self):
        media = self.write('VF - Old Service.mp4', 'x')
        self.write('VF - Old Service.srt', UPLOADED_SRT)
        record = {'file': str(media), 'title': 'Old Service', 'request': {
            'url': 'https://www.youtube.com/watch?v=old1', 'start': 60, 'end': 150, 'duration': 3600,
            'kind': 'mp4', 'subtitle': 'YouTube auto-captions|en', 'precise': False}}
        server.HISTORY.write_text(json.dumps([record]))
        found = server.describe_source(str(media))
        self.assertEqual(found['saved'], {'kind': 'youtube-auto', 'language': 'en', 'basis': 'saved-media'})
        self.assertEqual(found['section'], {'start': 60, 'end': 150, 'exact': False})
        self.assertTrue(found['youtube'])
        # It stays where it is; its captions get a folder in the library.
        self.assertEqual(server.captions_home(media, record),
                         self.dir / 'Downloads' / 'Media Tools Outputs' / 'Old Service')

    def test_captions_job_from_saved_subtitles_without_setup(self):
        home = server.recording_folder(server.destination(), 'Sunday Service', 'abc123')
        media = home / 'Media' / 'Sunday Service.mp3'
        media.write_bytes(b'x')
        raw = home / 'Media' / 'Sunday Service.youtube-auto.en.vtt'
        raw.write_text(ROLLING_VTT, encoding='utf-8')
        server.HISTORY.write_text(json.dumps([{'file': str(media), 'title': 'Sunday Service', 'folder': str(home),
            'video_id': 'abc123', 'duration': 60, 'request': {'url': 'https://www.youtube.com/watch?v=abc123'},
            'captions': {'raw': str(raw), 'srt': str(media.with_suffix('.srt')), 'language': 'en', 'source': 'auto'}}]))
        job = {}
        server.captions_job(job, {'source': str(media), 'lead': 0, 'track': 'saved', 'track_name': 'English'})
        share = Path(job['file'])
        self.assertEqual(share, home / 'Captions' / 'Run 001' / '01 - PREMIERE CAPTIONS - Sunday Service.json')
        self.assertEqual(Path(job['result']['recording_folder']), home)
        doc = json.loads(share.read_text(encoding='utf-8'))
        self.assertEqual((doc['transcript']['kind'], doc['transcript']['name'], doc['timing_precision']),
                         ('youtube-auto', 'English', 'word'))
        self.assertFalse(any((self.storage / 'staging').iterdir()))

    def test_a_title_that_starts_with_a_dash_is_not_read_as_an_option(self):
        for title in ('-Live', '--Easter2026'):
            with self.subTest(title=title):
                home = server.recording_folder(server.destination(), title, 'abc123')
                media = home / 'Media' / 'service.mp3'
                media.write_bytes(b'x')
                raw = home / 'Media' / 'service.youtube-auto.en.vtt'
                raw.write_text(ROLLING_VTT, encoding='utf-8')
                server.HISTORY.write_text(json.dumps([{'file': str(media), 'title': title, 'folder': str(home),
                    'video_id': 'abc123', 'duration': 60, 'request': {'url': 'https://www.youtube.com/watch?v=abc123'},
                    'captions': {'raw': str(raw), 'srt': str(media.with_suffix('.srt')), 'language': 'en', 'source': 'auto'}}]))
                job = {}
                server.captions_job(job, {'source': str(media), 'lead': 0, 'track': 'saved', 'track_name': '-English'})
                self.assertTrue(Path(job['file']).is_file(), job.get('log'))
                self.assertIn(title, Path(job['file']).name)
                doc = json.loads(Path(job['file']).read_text(encoding='utf-8'))
                self.assertEqual(doc['transcript']['name'], '-English')


if __name__ == '__main__':
    unittest.main()
