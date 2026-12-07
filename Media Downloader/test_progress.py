import json
import sys
import unittest

import progress
import server


class ProgressTests(unittest.TestCase):
    def test_fraction_fills_the_phase_slice(self):
        job = {'state': 'running', 'percent': 0.0}
        progress.phase(job, 10, 50)
        progress.fraction(job, 0.5)
        self.assertAlmostEqual(job['percent'], 30)

    def test_never_goes_backwards(self):
        job = {'state': 'running', 'percent': 0.0}
        progress.phase(job, 0, 100)
        progress.fraction(job, 0.6)
        progress.fraction(job, 0.2)
        self.assertAlmostEqual(job['percent'], 60)
        progress.phase(job, 40, 80)  # a later phase that starts lower keeps the figure
        self.assertAlmostEqual(job['percent'], 60)

    def test_estimate_moves_but_stays_inside_its_slice(self):
        job = {'state': 'running', 'percent': 0.0}
        progress.phase(job, 20, 40, expected=10)
        start = job['phase_started']
        self.assertAlmostEqual(progress.current(job, start), 20)
        at_expected = progress.current(job, start + 10)
        self.assertTrue(30 < at_expected < 35, at_expected)
        self.assertLess(progress.current(job, start + 1000), 40)

    def test_finished_job_reports_its_own_figure(self):
        job = {'state': 'done', 'percent': 100}
        self.assertEqual(progress.current(job), 100)

    def test_public_hides_bookkeeping(self):
        job = {'state': 'running', 'percent': 0.0, 'stage': 'x'}
        progress.phase(job, 0, 10, expected=5)
        shown = progress.public(job)
        self.assertNotIn('span', shown)
        self.assertNotIn('expected', shown)
        self.assertEqual(shown['stage'], 'x')


class RunLineTests(unittest.TestCase):
    def run_lines(self, job, *lines):
        script = 'import sys\nfor line in sys.argv[1:]: print(line, flush=True)'
        server.run(job, [sys.executable, '-c', script, *lines])
        return job

    def test_phase_and_fraction_lines(self):
        job = self.run_lines({'state': 'running', 'percent': 0.0},
                             'VFPHASE 3 70 0 Transcribing', 'VFFRACTION 0.5')
        self.assertEqual(job['stage'], 'Transcribing')
        self.assertAlmostEqual(job['percent'], 36.5)

    def test_parts_count_the_whole_download_from_the_start(self):
        # Video size is known; audio has only a bitrate (128 kbit/s for 100 s = 1.6 MB).
        parts = [{'format_id': '137', 'filesize': 8_400_000}, {'format_id': '251', 'tbr': 128}]
        job = {'state': 'running', 'percent': 0.0, 'media_duration': 100}
        progress.phase(job, 0, 100)
        self.run_lines(job, 'VFPARTS ' + json.dumps(parts), 'VFPROGRESS 137 4200000 NA NA')
        self.assertAlmostEqual(job['percent'], 42)

    def test_bad_lines_are_ignored(self):
        job = self.run_lines({'state': 'running', 'percent': 0.0},
                             'VFPHASE x y z', 'VFFRACTION nope', 'VFPARTS {broken')
        self.assertEqual(job['percent'], 0.0)


if __name__ == '__main__':
    unittest.main()
