"""Issue #3: words per caption, and rebuilding captions from saved timings.

Runs anywhere (no FFmpeg, no speech model, no Premiere). The fixtures in fixtures/ are a
word-timed sermon transcript in Whisper's format and sentence-timed uploaded subtitles; every
output folder is temporary.
"""
import json, re, shutil
from pathlib import Path
from unittest.mock import patch

import server
import caption_groups as cg
import transcript_export
from test_captions_workflow import Temp, run_prepare

FIXTURES = Path(__file__).resolve().parent / 'fixtures'
WORDS = FIXTURES / 'sermon-words.json'
SENTENCES = FIXTURES / 'sentence-subtitles.en.srt'
SRT_ROW = re.compile(r'(\d+)\n(\d\d):(\d\d):(\d\d),(\d{3}) --> (\d\d):(\d\d):(\d\d),(\d{3})\n(.+?)\n(?:\n|$)', re.S)


def read_srt(path):
    rows = []
    for m in SRT_ROW.finditer(Path(path).read_text(encoding='utf-8')):
        g = m.groups()
        start = int(g[1]) * 3600 + int(g[2]) * 60 + int(g[3]) + int(g[4]) / 1000
        end = int(g[5]) * 3600 + int(g[6]) * 60 + int(g[7]) + int(g[8]) / 1000
        rows.append({'start': start, 'end': end, 'text': g[9]})
    return rows


def spoken_words():
    data = json.loads(WORDS.read_text(encoding='utf-8'))
    return [w['word'].strip() for s in data['segments'] for w in s['words']]


class GroupingTests(Temp):
    def grouped(self, limit, lead=0.0):
        data = json.loads(WORDS.read_text(encoding='utf-8'))
        return cg.group_transcript(data, lead, 20, limit)

    def test_caps_1_2_4_8_keep_every_word_in_order(self):
        for limit in (1, 2, 4, 8):
            with self.subTest(limit=limit):
                cues = self.grouped(limit)
                self.assertEqual(' '.join(c['text'] for c in cues).split(), spoken_words())
                # The ceiling holds, except where words share one moment (counted and flagged).
                over = [c for c in cues if len(c['text'].split()) > limit]
                self.assertTrue(all('More than' in ' '.join(c['flags']) for c in over))
                self.assertLessEqual(len(over), 1)
                for a, b in zip(cues, cues[1:]):
                    self.assertGreater(a['end_ms'], a['start_ms'])
                    self.assertEqual(a['end_ms'], b['start_ms'])   # no gaps, no overlaps

    def test_one_word_mode(self):
        cues = self.grouped(1)
        self.assertEqual([c['text'] for c in cues[:4]], ['Good', 'morning,', 'church.', 'We'])

    def test_breaks_at_punctuation_and_pauses(self):
        cues = [c['text'] for c in self.grouped(4)]
        self.assertEqual(cues[0], 'Good morning, church.')
        # A sentence never runs on into the next one inside a caption.
        self.assertFalse(any(re.search(r'[.!?] \S', c) for c in cues))
        # The pause after "Bibles" ends a caption there.
        self.assertTrue(any(c.endswith('Bibles') for c in cues), cues)
        # A repeat is two captions, both kept.
        self.assertEqual(cues.count('Amen.'), 2)

    def test_eight_word_cap_still_prefers_whole_phrases(self):
        cues = [c['text'] for c in self.grouped(8)]
        self.assertIn('Good morning, church.', cues)
        self.assertTrue(all(len(c.split()) <= 8 for c in cues))

    def test_zero_length_word_stays_without_a_zero_length_caption(self):
        cues = self.grouped(1)
        texts = [c['text'] for c in cues]
        self.assertIn('Yes Lord,', texts)   # both words at 13.0 s share one caption
        self.assertTrue(all(c['end_ms'] > c['start_ms'] for c in cues))

    def test_lead_near_the_start_does_not_break_the_limit(self):
        data = {'segments': [{'words': [{'word': w, 'start': s, 'end': s + .2} for w, s in
                                        [('One', .1), ('two', .4), ('three', .7), ('four', 1.0)]]}]}
        cues = cg.group_transcript(data, 1.0, 5, 1)
        self.assertEqual([c['text'] for c in cues], ['One', 'two', 'three', 'four'])
        self.assertEqual([c['start_ms'] for c in cues], [0, 400, 700, 1000])

    def test_words_setting_is_checked(self):
        self.assertEqual(cg.checked_words('4'), 4)
        for bad in (0, 13, 'four', 2.5, None, True):
            with self.subTest(bad=bad), self.assertRaisesRegex(ValueError, '1 to 12'):
                cg.checked_words(bad)

    def test_cue_only_captions_are_kept_and_counted(self):
        import caption_tracks as ct
        cues, precision = ct.read_track(SENTENCES)
        self.assertEqual(precision, 'cue')
        planned = cg.plan(cues, precision, 4, 0, 10)
        self.assertFalse(planned['split'])
        self.assertEqual(planned['over_limit'], 1)
        # The zero-length "Amen." joins the caption before instead of becoming an invalid cue.
        self.assertEqual(planned['captions'][-1]['text'], 'Let us pray. Amen.')
        self.assertTrue(all(c['end'] > c['start'] for c in planned['captions']))


class RunTests(Temp):
    def whisper_run(self, words, lead=0.0, origin=None, title='Sunday Sermon'):
        media = self.write('Media/recording.mp3', '')
        return run_prepare(media, '--transcript', WORDS, '--lead', lead, '--words', words, '--duration', 20,
                           '--captions-dir', self.dir / 'Captions', '--title', title,
                           '--origin', json.dumps(origin or {}))

    def rebuild(self, share, words, lead=0.0):
        return run_prepare('--rebuild', share, '--words', words, '--lead', lead)

    def test_run_writes_the_limit_into_the_srt_and_the_handoff(self):
        done, result = self.whisper_run(2)
        self.assertEqual(done.returncode, 0, done.stderr)
        rows = read_srt(result['files']['srt'])
        self.assertTrue(all(len(r['text'].split()) <= 2 for r in rows if 'Yes Lord' not in r['text']))
        self.assertEqual(' '.join(r['text'] for r in rows).split(), spoken_words())
        self.assertEqual(result['words'], 2)
        doc = json.loads(Path(result['files']['share']).read_text(encoding='utf-8'))
        self.assertEqual(doc['captions_srt_words_per_caption'], 2)
        notes = (Path(result['review_folder']) / 'START HERE.txt').read_text(encoding='utf-8')
        self.assertIn('at most 2 words', notes)

    def test_default_is_four_words(self):
        media = self.write('Media/recording.mp3', '')
        done, result = run_prepare(media, '--transcript', WORDS, '--lead', 0, '--duration', 20,
                                   '--captions-dir', self.dir / 'Captions', '--title', 'Default')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(result['words'], 4)

    def test_rebuild_with_a_new_cap_keeps_the_earlier_run(self):
        first = self.whisper_run(4, lead=0.5)[1]
        before = Path(first['files']['srt']).read_bytes()
        done, second = self.rebuild(first['files']['share'], 8, lead=0.5)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual([Path(first['folder']).name, Path(second['folder']).name], ['Run 001', 'Run 002'])
        self.assertEqual(Path(first['files']['srt']).read_bytes(), before)   # the earlier run is untouched
        self.assertNotIn('Transcribing', done.stdout)
        old, new = read_srt(first['files']['srt']), read_srt(second['files']['srt'])
        self.assertLess(len(new), len(old))
        self.assertTrue(all(len(r['text'].split()) <= 8 for r in new))
        self.assertEqual(' '.join(r['text'] for r in new).split(), spoken_words())
        # The transcript itself is the same; only the caption breaks changed.
        a = json.loads(Path(first['files']['share']).read_text(encoding='utf-8'))
        b = json.loads(Path(second['files']['share']).read_text(encoding='utf-8'))
        self.assertEqual(a['cues'], b['cues'])
        self.assertEqual(b['captions_srt_words_per_caption'], 8)
        self.assertTrue((Path(second['review_folder']) / 'Transcript from Run 001.json').is_file())

    def test_trimmed_source_keeps_its_time_origin_and_applies_lead_once(self):
        origin = {'url': 'https://www.youtube.com/watch?v=abc123', 'video_id': 'abc123',
                  'source_in_point': 1800, 'in_point_exact': False}
        first = self.whisper_run(4, lead=0.5, origin=origin)[1]
        done, second = self.rebuild(first['files']['share'], 2, lead=0.5)
        self.assertEqual(done.returncode, 0, done.stderr)
        doc = json.loads(Path(second['files']['share']).read_text(encoding='utf-8'))
        self.assertEqual(doc['time_origin']['source_in_point_seconds'], 1800)
        self.assertIn('keyframe', doc['time_origin']['note'])
        self.assertEqual(doc['source']['video_id'], 'abc123')
        self.assertEqual((doc['cues'][0]['start'], doc['cues'][0]['source_start']), (0.4, 1800.4))
        # Every caption shows 0.5 s before its first word is spoken (held at 0 at the very start):
        # the lead is applied once, not again on top of the earlier run's.
        data = json.loads(WORDS.read_text(encoding='utf-8'))
        starts = [w['start'] for s in data['segments'] for w in s['words']]
        rows, used = read_srt(second['files']['srt']), 0
        for row in rows:
            expected = max(0.0, starts[used] - 0.5)
            if 'Yes' not in row['text']:
                self.assertAlmostEqual(row['start'], expected, places=2, msg=row)
            used += len(row['text'].split())
        self.assertEqual(rows[0]['start'], 0.0)

    def test_sentence_timed_subtitles_say_why_they_were_not_split(self):
        media = self.write('Media/recording.mp3', '')
        done, result = run_prepare(media, '--track', SENTENCES, '--track-info', json.dumps({'kind': 'youtube-uploaded'}),
                                   '--lead', 0, '--words', 4, '--duration', 10, '--captions-dir', self.dir / 'Captions',
                                   '--title', 'Welcome')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(result['over_limit'], 1)
        rows = read_srt(result['files']['srt'])
        self.assertEqual(rows[0]['text'], 'Welcome everyone to our Sunday service, we are glad you came today')
        self.assertTrue(all(r['end'] > r['start'] for r in rows))
        notes = (Path(result['review_folder']) / 'START HERE.txt').read_text(encoding='utf-8')
        self.assertIn('Generate word timings for this excerpt', notes)

    def test_rebuild_refuses_files_that_are_not_transcripts(self):
        other = self.write('Captions/Run 001/Other - SEND FOR SHORTS.json', '{"schema": "something-else", "cues": []}')
        done, result = self.rebuild(other, 4)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn('isn’t a Media Tools transcript', done.stderr)
        self.assertEqual(sorted(p.name for p in (self.dir / 'Captions').iterdir()), ['Run 001'])


class ServerLimitTests(Temp):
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

    def recording(self, raw=None):
        home = server.recording_folder(server.destination(), 'Sunday Sermon', 'abc123')
        media = home / 'Media' / 'Sunday Sermon.mp3'
        media.write_bytes(b'x')
        record = {'file': str(media), 'title': 'Sunday Sermon', 'folder': str(home), 'video_id': 'abc123',
                  'duration': 20, 'request': {'url': 'https://www.youtube.com/watch?v=abc123'}}
        if raw:
            record['captions'] = {'raw': str(raw), 'language': 'en', 'source': 'uploaded'}
        server.HISTORY.write_text(json.dumps([record]))
        return home, media

    def test_new_exports_ignore_a_remembered_words_setting(self):
        # Words per caption moved to the Premiere panel (1.14.0). A value an earlier version saved
        # doesn't change new runs, and isn't written again; a request's own value (a rebuild) still counts.
        server.PREFERENCES.write_text(json.dumps({'caption_words': 6, 'accent': 'mint'}))
        self.assertEqual(server.words_for({}), 4)
        self.assertEqual(server.words_for({'words': 2}), 2)
        with self.assertRaisesRegex(ValueError, '1 to 12'):
            server.words_for({'words': 20})
        saved = server.save_preferences({'caption_words': 3, 'accent': 'mint'})
        self.assertNotIn('caption_words', saved)
        self.assertNotIn('caption_words', json.loads(server.PREFERENCES.read_text()))

    def test_retired_premiere_style_setting_still_loads(self):
        # 1.9.0 saved a Premiere style reminder; those settings files keep working, and the name is
        # neither offered to the page's controls nor written again.
        server.PREFERENCES.write_text(json.dumps({'caption_words': 2, 'premiere_style': 'VF Box', 'accent': 'mint'}))
        self.assertEqual(server.words_for({}), 4)
        saved = server.save_preferences({'premiere_style': 'Other', 'caption_words': 3})
        self.assertNotIn('premiere_style', saved)
        self.assertNotIn('premiere_style', json.loads(server.PREFERENCES.read_text()))
        self.assertEqual(saved['accent'], 'mint')
        # Fresh settings: no file at all.
        server.PREFERENCES.unlink()
        self.assertEqual(server.words_for({}), 4)

    def test_preview_from_saved_subtitles_then_from_the_newest_run(self):
        home, media = self.recording()
        raw = shutil.copy(SENTENCES, home / 'Media' / 'Sunday Sermon.youtube-uploaded.en.srt')
        self.recording(raw)
        preview = server.caption_preview({'file': str(media), 'words': 4, 'lead': 0})
        self.assertEqual((preview['from'], preview['split'], preview['over_limit']),
                         ('the subtitles saved with this download', False, 1))
        # After a Whisper run, the preview uses its word timings and splits to the limit.
        done, result = run_prepare(media, '--transcript', WORDS, '--lead', 0, '--words', 4, '--duration', 20,
                                   '--captions-dir', home / 'Captions', '--title', 'Sunday Sermon')
        self.assertEqual(done.returncode, 0, done.stderr)
        preview = server.caption_preview({'file': str(media), 'words': 2, 'lead': 0})
        self.assertEqual((preview['from'], preview['split'], preview['over_limit']), ('Run 001 (Whisper)', True, 0))
        self.assertEqual(preview['run'], result['files']['premiere'])
        self.assertEqual(preview['captions'][0]['text'], 'Good morning,')
        self.assertLessEqual(len(preview['captions']), server.PREVIEW_CAPTIONS)

    def test_preview_without_timings_says_so(self):
        home, media = self.recording()
        self.assertEqual(server.caption_preview({'file': str(media), 'words': 4}), {'available': False, 'words': 4})

    def test_rebuild_job_makes_the_next_run(self):
        home, media = self.recording()
        done, result = run_prepare(media, '--transcript', WORDS, '--lead', 0, '--words', 4, '--duration', 20,
                                   '--captions-dir', home / 'Captions', '--title', 'Sunday Sermon')
        job = {}
        with patch.object(server, 'run', side_effect=lambda job_, args, env=None, **_: self.real(job_, args)):
            server.rebuild_job(job, {'file': result['files']['share'], 'words': 1, 'lead': 0})
        self.assertEqual(Path(job['result']['folder']).name, 'Run 002')
        self.assertEqual(job['result']['words'], 1)

    def real(self, job, args):
        done = run_prepare(*args[2:])[1]
        job['result'] = done
        return ''

    def test_rebuild_only_accepts_finished_runs(self):
        home, media = self.recording()
        for bad in (str(media), str(home / 'Captions' / 'Run 001' / 'x.json'), 'relative - SEND FOR SHORTS.json',
                    str(home / 'Captions' / 'Run 001' / '02 - CAPTIONS SRT - Sunday Sermon.srt'),
                    str(home / 'Captions' / 'Run 001' / 'Source and Review' / 'grouped-timings.json')):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                server.checked_share(bad)

    def legacy_run(self, home):
        """A run as Media Tools wrote it before 1.13.0: the old names, no Premiere file."""
        done, result = run_prepare(home / 'Media' / 'Sunday Sermon.mp3', '--transcript', WORDS, '--lead', 0,
                                   '--words', 4, '--duration', 20, '--captions-dir', home / 'Captions',
                                   '--title', 'Sunday Sermon')
        self.assertEqual(done.returncode, 0, done.stderr)
        run = Path(result['folder'])
        Path(result['files']['premiere']).unlink()
        Path(result['files']['share']).rename(run / 'Sunday Sermon - SEND FOR SHORTS.json')
        Path(result['files']['srt']).rename(run / 'Sunday Sermon - Captions.srt')
        return run

    def test_earlier_runs_with_the_old_names_still_preview_and_rebuild(self):
        home, media = self.recording()
        run = self.legacy_run(home)
        legacy = run / 'Sunday Sermon - SEND FOR SHORTS.json'
        self.assertEqual(transcript_export.run_files(run),
                         {'share': legacy, 'srt': run / 'Sunday Sermon - Captions.srt'})
        preview = server.caption_preview({'file': str(media), 'words': 2, 'lead': 0})
        self.assertEqual((preview['from'], preview['run']), ('Run 001 (Whisper)', str(legacy)))
        self.assertEqual(server.checked_share(str(legacy)), legacy)
        job = {}
        with patch.object(server, 'run', side_effect=lambda job_, args, env=None, **_: self.real(job_, args)):
            server.rebuild_job(job, {'file': str(legacy), 'words': 2, 'lead': 0})
        files = {k: Path(v).name for k, v in job['result']['files'].items()}
        self.assertEqual(files, {'premiere': '01 - PREMIERE CAPTIONS - Sunday Sermon.json',
                                 'srt': '02 - CAPTIONS SRT - Sunday Sermon.srt',
                                 'share': '03 - SEND FOR SHORTS - Sunday Sermon.json'})
        self.assertEqual(Path(job['result']['folder']).name, 'Run 002')
        # The newest run is the new-named one, and the preview now reads its Premiere file.
        preview = server.caption_preview({'file': str(media), 'words': 2, 'lead': 0})
        self.assertEqual(Path(preview['run']).name, '01 - PREMIERE CAPTIONS - Sunday Sermon.json')
        # The earlier run is untouched.
        self.assertTrue(legacy.is_file())

    def test_a_rebuilt_run_can_be_rebuilt_from_either_json(self):
        home, media = self.recording()
        done, first = run_prepare(media, '--transcript', WORDS, '--lead', 0, '--words', 4, '--duration', 20,
                                  '--captions-dir', home / 'Captions', '--title', 'Sunday Sermon')
        self.assertEqual(done.returncode, 0, done.stderr)
        for n, key in enumerate(('premiere', 'share'), 2):
            job = {}
            with patch.object(server, 'run', side_effect=lambda job_, args, env=None, **_: self.real(job_, args)):
                server.rebuild_job(job, {'file': first['files'][key], 'words': 3, 'lead': 0})
            self.assertEqual(Path(job['result']['folder']).name, f'Run {n:03}')
            self.assertEqual(job['result']['precision'], 'word')
            self.assertEqual(Path(job['result']['files']['premiere']).name, '01 - PREMIERE CAPTIONS - Sunday Sermon.json')

    def test_names_are_recognised_by_purpose(self):
        names = transcript_export.file_names('Baptism Sunday')
        self.assertEqual(names, {'premiere': '01 - PREMIERE CAPTIONS - Baptism Sunday.json',
                                 'srt': '02 - CAPTIONS SRT - Baptism Sunday.srt',
                                 'share': '03 - SEND FOR SHORTS - Baptism Sunday.json'})
        cases = {**{n: p for p, n in names.items()},
                 'Baptism Sunday - SEND FOR SHORTS.json': 'share', 'Baptism Sunday - Captions.srt': 'srt',
                 'grouped-timings.json': None, 'START HERE.txt': None, '01 - PREMIERE CAPTIONS - .json': None,
                 'REVIEW ONLY - Flagged Captions.srt': None}
        for name, purpose in cases.items():
            with self.subTest(name=name):
                self.assertEqual(transcript_export.purpose_of(name), purpose)
        for name in [*names.values(), 'Baptism Sunday - SEND FOR SHORTS.json', 'Baptism Sunday - Captions.srt']:
            self.assertEqual(transcript_export.title_from(name), 'Baptism Sunday')


if __name__ == '__main__':
    import unittest
    unittest.main()
