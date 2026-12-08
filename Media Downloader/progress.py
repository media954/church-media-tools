"""One progress figure for a whole job, made of phases.

Each phase owns a slice of the bar (lo..hi percent). A phase that can measure
itself (bytes received, seconds of media processed, frames transcribed) reports
a fraction of its slice. A phase that cannot (merging, building, installing)
is given the time it usually takes, and the bar moves through its slice on
that estimate, slowing as it nears the end so it never claims to be done
before it is. The figure never goes backwards.
"""
import math
import time

INTERNAL = ('span', 'phase_started', 'expected')


def phase(job, lo, hi, stage=None, expected=None):
    """Start a phase covering lo..hi percent. expected: usual seconds, for phases that can't measure.

    A job made of several smaller jobs (a list of links) sets job['scale'] = (start, width): each
    item's own 0..100 then fills only its share of the whole bar.
    """
    if job.get('scale'):
        start, width = job['scale']
        lo, hi = start + float(lo) * width / 100, start + float(hi) * width / 100
    job['percent'] = max(job.get('percent') or 0.0, float(lo))
    job.update(span=(float(lo), float(hi)), phase_started=time.monotonic(), expected=expected)
    if stage:
        job['stage'] = stage
        job.pop('detail', None)


def fraction(job, value):
    """Report how much of the current phase is done, from 0 to 1."""
    lo, hi = job.get('span', (0.0, 100.0))
    value = min(1.0, max(0.0, float(value)))
    job['percent'] = min(99.9, max(job.get('percent') or 0.0, lo + (hi - lo) * value))


def current(job, now=None):
    """The percent to show now, including the estimate for a phase that can't measure itself."""
    percent = job.get('percent')
    if job.get('state') not in (None, 'running'):
        return percent
    expected = job.get('expected')
    if expected and 'span' in job:
        lo, hi = job['span']
        elapsed = (now if now is not None else time.monotonic()) - job['phase_started']
        # Reaches about 63% of the slice at the expected time, 86% at twice it, never 100%.
        estimate = lo + (hi - lo) * 0.97 * (1 - math.exp(-elapsed / expected))
        percent = min(99.9, max(percent or 0.0, estimate))
    return percent


def public(job):
    """The job as the page sees it: internal bookkeeping removed, percent brought up to date."""
    return {**{k: v for k, v in job.items() if k not in INTERNAL}, 'percent': current(job)}
