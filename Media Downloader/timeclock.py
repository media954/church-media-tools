"""Home's time clock: a local log of clock-in, break, resume and clock-out times, kept on this Mac only.

The page (assets/timeclock.js) works out the hours; this module checks each change and stores it. Only the
event type and its time (epoch milliseconds) are kept, in timeclock.json beside the planner. Nothing here
talks to Jibble or any other service, writes to the activity log or turns time into tasks or calendar events.

A change is {"revision": n, "add": {"type": ..., "at": ms}}. It applies only to revision n, so a second click
or another window acting on an older state is refused instead of being recorded twice. The file is replaced
in one step: a failed write leaves the last saved state exactly as it was.
"""
import json
from pathlib import Path

TYPES = ('in', 'break', 'resume', 'out')
# What each event may follow: the state before it (off the clock, working or on a break).
ALLOWED = {'off': ('in',), 'working': ('break', 'out'), 'break': ('resume', 'out')}
AFTER = {'in': 'working', 'break': 'break', 'resume': 'working', 'out': 'off'}
DAY_MS = 86400000
# Finished shifts are kept while they can still count towards this week (or the one before, at any offset).
KEEP_MS = 15 * DAY_MS
LATEST_MS = 253402300799000   # 9999-12-31: anything later isn't a real time


def fresh():
    return {'revision': 0, 'events': []}


def mode(events):
    """off, working or break after these events."""
    return AFTER[events[-1]['type']] if events else 'off'


def valid_state(state):
    """A stored state that follows the rules from the start, else None."""
    if not isinstance(state, dict):
        return None
    revision, events = state.get('revision'), state.get('events')
    if type(revision) is not int or revision < 0 or not isinstance(events, list):
        return None
    clean, current, last = [], 'off', None
    for event in events:
        if not isinstance(event, dict) or set(event) != {'type', 'at'}:
            return None
        kind, at = event['type'], event['at']
        if kind not in ALLOWED[current] or type(at) is not int or not 0 < at <= LATEST_MS or (last is not None and at < last):
            return None
        clean.append({'type': kind, 'at': at})
        current, last = AFTER[kind], at
    return {'revision': revision, 'events': clean}


def prune(events, now):
    """Drop finished shifts that ended long before now; an open shift and anything recent stay."""
    start = 0
    for i, event in enumerate(events):
        if event['type'] == 'out' and event['at'] < now - KEEP_MS:
            start = i + 1
    return events[start:]


def apply(state, change):
    """The state after one change, or ValueError with a short reason. state is never modified."""
    if not isinstance(change, dict) or not isinstance(change.get('add'), dict):
        raise ValueError('Invalid time clock change.')
    if change.get('revision') != state['revision']:
        raise ValueError('The time clock changed in another window. It has been refreshed.')
    add = change['add']
    kind, at = add.get('type'), add.get('at')
    if kind not in TYPES or type(at) is not int or not 0 < at <= LATEST_MS or set(add) != {'type', 'at'}:
        raise ValueError('Invalid time clock change.')
    current = mode(state['events'])
    if kind not in ALLOWED[current]:
        raise ValueError('That doesn’t apply now. The time clock has been refreshed.')
    if state['events'] and at < state['events'][-1]['at']:
        raise ValueError('That time is earlier than the last entry.')
    events = prune(state['events'] + [{'type': kind, 'at': at}], at)
    return {'revision': state['revision'] + 1, 'events': events}


def read(path, aside=None):
    """The saved log. A damaged file is set aside (aside(path)) and the clock starts empty."""
    path = Path(path)
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return fresh()
    except ValueError:
        data = None
    state = valid_state(data)
    if state is None:
        if aside:
            aside(path)
        return fresh()
    return state


def handle(path, change, write, aside=None):
    """Read ({}) or apply one change and save it with write(path, state). Returns the state now saved."""
    state = read(path, aside)
    if not change:
        return state
    new = apply(state, change)
    write(path, new)
    return new

