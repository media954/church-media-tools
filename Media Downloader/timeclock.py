"""Home's time clock: a local log of clock-in, break, resume and clock-out times, kept on this Mac only.

The page (assets/timeclock.js) works out the hours; this module checks each change and stores it. Only the
event type and its time (epoch milliseconds) are kept, in timeclock.json beside the planner. Nothing here
talks to Jibble or any other service, writes to the activity log or turns time into tasks or calendar events.

A change is {"revision": n, "add": {"type": ..., "at": ms}}. It applies only to revision n, so a second click
or another window acting on an older state is refused instead of being recorded twice. The file is replaced
in one step: a failed write leaves the last saved state exactly as it was.

A time ahead of this Mac's clock is refused before anything is pruned, so a wrong date can never drop recent
work; a log whose last entry is ahead of the clock (the clock went back) is reported for the person to check.
The page and this server read the same clock, so pruning is also held to the log itself: a punch prunes from the
last saved entry, never its own time, and drops at most one old shift. After a wrong date has been fixed,
{"revision": n, "drop_future": true} removes only the entries later than this Mac’s clock.

Optional reminders (Settings › Time clock reminders) live apart, in timeclock-reminders.json: the days and
times chosen and which reminders have already been shown. {"reminders": {...}} replaces them; every reply
carries them under "reminders". timeclock.json itself keeps exactly {"revision", "events"}.
"""
import json
import re
import time
from pathlib import Path

TYPES = ('in', 'break', 'resume', 'out')
# What each event may follow: the state before it (off the clock, working or on a break).
ALLOWED = {'off': ('in',), 'working': ('break', 'out'), 'break': ('resume', 'out')}
AFTER = {'in': 'working', 'break': 'break', 'resume': 'working', 'out': 'off'}
DAY_MS = 86400000
# Finished shifts are kept while they can still count towards this week (or the one before, at any offset).
KEEP_MS = 15 * DAY_MS
LATEST_MS = 253402300799000   # 9999-12-31: anything later isn't a real time
# How far a new entry may be ahead of this Mac's clock (the page and this server read the same clock).
AHEAD_MS = 5 * 60000

HHMM = re.compile(r'^([01]\d|2[0-3]):[0-5]\d$')
DATE = re.compile(r'^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$')


def fresh():
    return {'revision': 0, 'events': []}


def no_reminders():
    """Nothing chosen: no assumed workday."""
    return {'days': [], 'start': {'on': False, 'at': ''}, 'end': {'on': False, 'at': ''}, 'seen': {}, 'snooze': None}


def now_ms():
    return int(time.time() * 1000)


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


def prune(events, now, most=None):
    """Drop finished shifts that ended long before now (at most `most` of them); an open shift and anything recent
    stay."""
    start = dropped = 0
    for i, event in enumerate(events):
        if event['type'] == 'out' and event['at'] < now - KEEP_MS:
            if most is not None and dropped >= most:
                break
            start, dropped = i + 1, dropped + 1
    return events[start:]


def drop_future(state, change, now=None):
    """The state without its entries later than this Mac’s clock (a wrong date, since fixed), or ValueError."""
    if set(change) != {'revision', 'drop_future'} or change['drop_future'] is not True:
        raise ValueError('Invalid time clock change.')
    if change['revision'] != state['revision']:
        raise ValueError('The time clock changed in another window. It has been refreshed.')
    now = now_ms() if now is None else now
    # A prefix of a valid log is still valid: only the newest entries can be the future ones.
    keep = [e for e in state['events'] if e['at'] <= now + AHEAD_MS]
    if len(keep) == len(state['events']):
        raise ValueError('No time clock entry is later than this Mac’s clock.')
    return {'revision': state['revision'] + 1, 'events': keep}


def apply(state, change, now=None):
    """The state after one change, or ValueError with a short reason. state is never modified. now is this Mac's
    clock in epoch milliseconds (read here when not given)."""
    if isinstance(change, dict) and 'drop_future' in change:
        return drop_future(state, change, now)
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
    now = now_ms() if now is None else now
    # Checked before pruning: a wrong future time would otherwise drop the shifts it seems to be weeks past.
    if at > now + AHEAD_MS:
        raise ValueError('That time is ahead of this Mac’s clock. Check the date and time, then try again.')
    if state['events'] and at < state['events'][-1]['at']:
        if state['events'][-1]['at'] > now + AHEAD_MS:
            # The clock went back (or the log holds a future time): say so, keep everything as it is.
            raise ValueError('The last time clock entry is later than this Mac’s clock. Check the date and time '
                             'in System Settings. Nothing was changed.')
        raise ValueError('That time is earlier than the last entry.')
    # Pruned from the last saved entry, one old shift at most: a wrong date on this Mac (the page's and this
    # server's alike) can't sweep the history away in one punch.
    last = state['events'][-1]['at'] if state['events'] else at
    events = prune(state['events'], min(at, last), most=1) + [{'type': kind, 'at': at}]
    return {'revision': state['revision'] + 1, 'events': events}


def valid_reminders(doc):
    """Reminder settings that follow the format exactly, else None."""
    if not isinstance(doc, dict) or set(doc) != {'days', 'start', 'end', 'seen', 'snooze'}:
        return None
    days = doc['days']
    if not isinstance(days, list) or len(days) > 7 or any(type(d) is not int or not 0 <= d <= 6 for d in days) \
            or len(set(days)) != len(days):
        return None
    out = {'days': sorted(days)}
    for kind in ('start', 'end'):
        part = doc[kind]
        if not isinstance(part, dict) or set(part) != {'on', 'at'} or type(part['on']) is not bool \
                or not isinstance(part['at'], str) or not (part['at'] == '' or HHMM.match(part['at'])):
            return None
        out[kind] = {'on': part['on'], 'at': part['at']}
    seen = doc['seen']
    if not isinstance(seen, dict) or not set(seen) <= {'start', 'end', 'cue'} \
            or any(not isinstance(v, str) or not DATE.match(v) for v in seen.values()):
        return None
    out['seen'] = dict(seen)
    snooze = doc['snooze']
    if snooze is not None:
        if not isinstance(snooze, dict) or set(snooze) != {'kind', 'date', 'until'} or snooze['kind'] not in ('start', 'end') \
                or not isinstance(snooze['date'], str) or not DATE.match(snooze['date']) \
                or type(snooze['until']) is not int or not 0 < snooze['until'] <= LATEST_MS:
            return None
        snooze = dict(snooze)
    out['snooze'] = snooze
    return out


def reminders_path(path):
    path = Path(path)
    return path.with_name(path.stem + '-reminders.json')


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


def read_reminders(path, aside=None):
    """The saved reminder settings (beside the log). A damaged file is set aside and none are on."""
    path = reminders_path(path)
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
    except FileNotFoundError:
        return no_reminders()
    except ValueError:
        data = None
    doc = valid_reminders(data)
    if doc is None:
        if aside:
            aside(path)
        return no_reminders()
    return doc


def handle(path, change, write, aside=None, now=None):
    """Read ({}), apply one change or replace the reminders ({"reminders": ...}) and save with write(path, data).
    Returns the state now saved, with the reminders under "reminders"."""
    state = read(path, aside)
    notes = read_reminders(path, aside)
    if isinstance(change, dict) and 'reminders' in change:
        doc = valid_reminders(change['reminders']) if set(change) == {'reminders'} else None
        if doc is None:
            raise ValueError('Invalid reminder settings.')
        write(reminders_path(path), doc)
        return dict(state, reminders=doc)
    if change:
        state = apply(state, change, now)
        write(path, state)
    return dict(state, reminders=notes)
