import json, os, sys, unittest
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
                for colour in ('sky', 'coral'):
                    self.assertEqual(server.save_preferences({'accent': colour})['accent'], colour)
                    self.assertEqual(server.preferences()['accent'], colour)
                with self.assertRaises(ValueError):
                    server.save_preferences({'accent': 'red'})

    def test_visual_preferences_round_trip_and_bounds(self):
        from unittest.mock import patch
        import tempfile
        from pathlib import Path
        palette = dict(accent_hue=274, grey_hue=286, lightness=-20, hex='#abcdEF',
                       saturation=100, brightness=100, tint=100, contrast=100, highlight=90, glow=100)
        visual = {k:v for k,v in palette.items() if k not in ('accent_hue','grey_hue','lightness')}
        visual.update(reduced=True)
        with tempfile.TemporaryDirectory() as folder, patch.object(server, 'PREFERENCES', Path(folder)/'prefs.json'):
            server.save_preferences(dict(visual=visual, custom_palette=palette))
            server.save_preferences({'level': True})
            self.assertEqual(server.preferences()['look_version'], server.LOOK_VERSION)
            self.assertEqual(server.client_preferences()['visual'], visual)
            self.assertEqual(server.client_preferences()['custom_palette'], palette)
            # Motion has no sliders since 1.37, and Brightness and Saturation keep readable bounds.
            for bad in [dict(speed=100), dict(saturation=39), dict(saturation=161), dict(brightness=79),
                        dict(brightness=121), dict(reduced=1), dict(hex='red'), dict(glow=True)]:
                with self.assertRaises(ValueError):
                    server.save_preferences(dict(visual=dict(visual, **bad)))
            self.assertEqual(server.client_preferences()['visual'], visual)

    def test_appearance_from_before_1_37_moves_safely(self):
        import tempfile, pathlib
        from unittest import mock
        motion = dict(speed=140, stretch=65, distance=18, lift=14, drift=3)
        old_visual = dict(hex='', saturation=100, brightness=100, tint=100, contrast=100, highlight=100, glow=100,
                          reduced=True, **motion)
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / 'preferences.json'
            with mock.patch.object(server, 'PREFERENCES', path):
                # Nothing saved, and the untouched old default (blue on cool grey): the new mint on charcoal.
                for saved in ({}, {'accent_hue': 274, 'grey_hue': 286, 'lightness': 0},
                              {'accent_hue': 274, 'grey_hue': 286, 'lightness': 0, 'visual': old_visual}):
                    path.write_text(json.dumps(saved))
                    prefs = server.client_preferences()
                    self.assertEqual((prefs['accent_hue'], prefs['grey_hue'], prefs['lightness']), (165, 250, 0), saved)
                    self.assertEqual({k: v for k, v in prefs['visual'].items() if k != 'reduced'},
                                     {k: v for k, v in server.LOOK_DEFAULTS.items() if k not in server.HUES})
                    self.assertEqual(prefs['visual']['reduced'], 'visual' in saved)   # Reduce motion is kept
                # A look of your own keeps its colours: the brighter 100% is offset, motion sliders go.
                path.write_text(json.dumps({'accent_hue': 200, 'grey_hue': 286, 'lightness': -20,
                                            'visual': dict(old_visual, saturation=85, brightness=75, tint=150)}))
                prefs = server.client_preferences()
                self.assertEqual((prefs['accent_hue'], prefs['lightness']), (200, -20))
                self.assertEqual(prefs['visual'], dict(hex='', saturation=52, brightness=89, tint=150, contrast=100,
                                                       highlight=100, glow=100, reduced=True))
                self.assertTrue(server.valid_look(prefs['visual']))
                # A hex base colour was used as is: only bounds apply. A grey accent (Saturation 0) gains colour.
                path.write_text(json.dumps({'accent_hue': 274, 'visual': dict(old_visual, hex='#123456', saturation=0),
                                            'custom_palette': dict(accent_hue=30, grey_hue=286, lightness=0, hex='',
                                                                   saturation=100, brightness=100, tint=100,
                                                                   contrast=100, highlight=100, glow=100)}))
                prefs = server.client_preferences()
                self.assertEqual((prefs['visual']['hex'], prefs['visual']['saturation'], prefs['visual']['brightness']),
                                 ('#123456', 40, 100))
                self.assertEqual((prefs['custom_palette']['saturation'], prefs['custom_palette']['brightness']), (61, 95))
                self.assertTrue(server.valid_look(prefs['custom_palette'], True))
                # Saving from 1.37 marks the file, so its own choices (even the old default) are kept as they are.
                server.save_preferences({'accent_hue': 274, 'grey_hue': 286, 'lightness': 0, 'custom_palette': None,
                                         'visual': {k: v for k, v in prefs['visual'].items()}})
                prefs = server.client_preferences()
                self.assertEqual((prefs['accent_hue'], prefs['grey_hue']), (274, 286))
                self.assertNotIn('speed', json.dumps(server.preferences()))

    def test_appearance_keeps_core_sliders_with_hue_tokens(self):
        import pathlib, re
        here = pathlib.Path(server.__file__).parent
        page = (here / 'index.html').read_text(encoding='utf-8')
        css = (here / 'assets' / 'interface.css').read_text(encoding='utf-8')
        appearance = page[page.index('appearance-card'):]
        order = [appearance.index(f'id="{name}"') for name in ('accentHue', 'greyHue', 'lightness')]
        self.assertEqual(order, sorted(order))   # accent, grey tone, lightness
        self.assertIn('>Lightness</label>', appearance)
        self.assertNotIn('swatch', page)
        for token in ('--accent-hue', '--grey-hue'):
            self.assertIn(f'var({token})', css)
            self.assertIn(token.replace('-', '_').upper().strip('_') + '__', page)   # filled in by the server
        self.assertFalse(re.search(r'data-accent=', css))

    def test_hues_migrate_and_save(self):
        import tempfile, pathlib
        from unittest import mock
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / 'preferences.json'
            with mock.patch.object(server, 'PREFERENCES', path):
                saved = server.client_preferences()
                self.assertEqual((saved['accent_hue'], saved['grey_hue']), (165, 250))   # mint on charcoal (1.37)
                # The old named accents keep their hue; blue on the cool grey was the untouched default.
                for accent, hue in server.ACCENT_HUES.items():
                    path.write_text(json.dumps({'accent': accent}))
                    self.assertEqual(server.client_preferences()['accent_hue'], 165 if accent == 'blue' else hue, accent)
                for warmth, hue in ((0, 265), (50, 250), (100, 75)):
                    path.write_text(json.dumps({'warmth': warmth, 'tone_scale': server.TONE_SCALE}))
                    self.assertEqual(server.client_preferences()['grey_hue'], hue, warmth)
                server.save_preferences({'accent_hue': 0, 'grey_hue': 359})
                saved = server.client_preferences()
                self.assertEqual((saved['accent_hue'], saved['grey_hue']), (0, 359))
                for value in (-1, 360, 12.5, '40', True, None):
                    for key in ('accent_hue', 'grey_hue'):
                        with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                            server.save_preferences({key: value})
                self.assertEqual(server.client_preferences()['accent_hue'], 0)

    def test_lightness_is_checked_remembered_and_separate(self):
        import tempfile
        from pathlib import Path
        from unittest import mock
        with tempfile.TemporaryDirectory() as folder:
            with mock.patch.object(server, 'PREFERENCES', Path(folder) / 'preferences.json'):
                self.assertEqual(server.client_preferences()['lightness'], 0)   # the current look by default
                server.save_preferences({'accent': 'mint', 'warmth': 40})
                saved = server.save_preferences({'lightness': -35})
                self.assertEqual((saved['lightness'], saved['warmth'], saved['accent']), (-35, 40, 'mint'))
                for value in (-105, 101, 7, 2.5, '10', True, None):
                    with self.subTest(value=value), self.assertRaises(ValueError):
                        server.save_preferences({'lightness': value})
                self.assertEqual(server.client_preferences()['lightness'], -35)
                server.save_preferences({'lightness': 0})
                self.assertEqual(server.client_preferences()['lightness'], 0)

    def test_warmth_migrates_and_saves_independently_of_accent(self):
        import tempfile, pathlib
        from unittest import mock
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / 'preferences.json'
            with mock.patch.object(server, 'PREFERENCES', path):
                self.assertEqual(server.client_preferences()['warmth'], 50)   # the cool grey, now mid-scale
                # Saved on the old cool-to-warm scale (before 1.16.0): moved so it looks the same.
                for old, new in ((0, 50), (40, 70), (100, 100), (5, 55)):
                    path.write_text(json.dumps({'warmth': old}))
                    self.assertEqual(server.client_preferences()['warmth'], new, old)
                path.write_text('{"greys":"warm","accent":"mint"}')
                self.assertEqual(server.client_preferences()['warmth'], 100)
                server.save_preferences({'warmth': 35})
                saved = server.client_preferences()
                self.assertEqual((saved['warmth'], saved['accent']), (35, 'mint'))
                for value in (-5, 105, 11, 'warm', True):
                    with self.subTest(value=value), self.assertRaises(ValueError):
                        server.save_preferences({'warmth': value})
                self.assertEqual(server.client_preferences()['warmth'], 35)


class RestartTests(unittest.TestCase):
    def setUp(self):
        from unittest import mock
        self.jobs = {'update': {'state': 'done', 'swap': '/tmp/swap.zsh'}}
        patches = [mock.patch.dict(server.JOBS, self.jobs, clear=True),
                   mock.patch.object(server.updater, 'launch_swap')]
        self.launch = [p.start() for p in patches][1]
        for p in patches: self.addCleanup(p.stop)

    def test_waits_for_a_running_job(self):
        server.JOBS['other'] = {'state': 'running', 'kind': 'download'}
        self.assertEqual(server.restart_for_update('update'), {'ok': False, 'waiting': 'the download'})
        self.launch.assert_not_called()
        server.JOBS['other']['state'] = 'done'
        self.assertTrue(server.restart_for_update('update')['ok'])
        self.launch.assert_called_once_with('/tmp/swap.zsh')

    def test_swap_starts_only_once(self):
        server.restart_for_update('update')
        self.assertTrue(server.restart_for_update('update')['already'])
        self.launch.assert_called_once()

    def test_failed_launch_can_be_retried(self):
        self.launch.side_effect = [OSError('no zsh'), None]
        with self.assertRaises(OSError):
            server.restart_for_update('update')
        self.assertEqual(server.restart_for_update('update'), {'ok': True})

    def test_needs_a_finished_update(self):
        with self.assertRaises(ValueError):
            server.restart_for_update('missing')


if __name__ == '__main__':
    unittest.main()
