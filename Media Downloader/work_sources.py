"""Where Home's "My work" list gets work from outside this Mac: the boundary for Chaser and Slack.

No live source is connected yet. Chaser documents an MCP service (https://api.trychaser.com/mcp), but a
connector authorised inside Claude doesn't authorise this app, and the client access, scopes, identity,
assignment filters, due-date meaning and per-person completion it would use haven't been confirmed. Until a
source is built here, `status()` says so plainly and `remote_items()` returns nothing: Home never shows an
invented account, a "synced" state or sample rows.

What a source adapter hands over, and what this module does with it:

- `normalize(record, source, me)` turns one provider record into the shape Home uses, or None if it isn't
  this person's work. Work is theirs when they are among its assignees (by stable ID, never by display name),
  or when it is personal to them (they own it and nobody is assigned). A mention or message alone is not an
  assignment, and work assigned only to others is left out even if this person created it.
- `merge(items)` drops repeats of the same task: same canonical key, or a verified shared reference (a Chaser
  task linked to a Slack message records that message's reference). Titles are never compared, so two
  different tasks with the same name both stay.
- Remote rows are read-only on this Mac unless a source confirms per-person completion; they are never saved
  into dashboard.json as local tasks, and credentials never go into that file, the web view or the logs.
"""
import datetime
import re

DATE = re.compile(r'\d{4}-\d{2}-\d{2}')
SOURCES = ('Chaser', 'Slack')


def valid_day(text):
    """A calendar date as YYYY-MM-DD (no time, no zone), or '' for none. Raises ValueError otherwise."""
    if text in ('', None):
        return ''
    if not isinstance(text, str) or not DATE.fullmatch(text):
        raise ValueError('Enter the due date as a calendar date.')
    datetime.date.fromisoformat(text)   # rejects 2027-02-29, 2026-13-01 …
    return text


def _instant(text):
    """An ISO 8601 instant with its offset kept (Z or ±hh:mm), or ''. The page shows it in local time."""
    if not isinstance(text, str) or not text:
        return ''
    try:
        moment = datetime.datetime.fromisoformat(text.replace('Z', '+00:00'))
    except ValueError:
        return ''
    return moment.isoformat() if moment.tzinfo else ''


def _link(url):
    return url if isinstance(url, str) and url.startswith('https://') and len(url) < 2000 else ''


def normalize(record, source, me):
    """One provider record as a Home item, or None when it isn't this person's open or closed work.

    record: {id, workspace, title, owner, assignees: [ids], due (date) or due_at (instant), done_by: [ids],
             project, link, refs: [shared references]}; me: this person's stable ID in that source."""
    if source not in SOURCES or not me or not isinstance(record, dict):
        return None
    rid, workspace, title = record.get('id'), record.get('workspace'), record.get('title')
    if not (isinstance(rid, str) and rid and isinstance(workspace, str) and workspace and isinstance(title, str) and title.strip()):
        return None
    assignees = [a for a in record.get('assignees') or [] if isinstance(a, str)]
    # A task you own with nobody assigned is a self-assignment (the brief counts those as yours).
    personal = not assignees and record.get('owner') == me
    if me not in assignees and not personal:
        return None
    try:
        due = valid_day(record.get('due') or '')
    except ValueError:
        due = ''
    return {
        'key': f'{source.lower()}:{workspace}:{rid}',
        'source': source,
        'title': title.strip()[:300],
        'project': record.get('project') if isinstance(record.get('project'), str) else '',
        'due': due,
        'dueAt': '' if due else _instant(record.get('due_at')),
        'done': me in (record.get('done_by') or []),   # this person's completion, not everyone's
        'link': _link(record.get('link')),
        'refs': sorted({r for r in record.get('refs') or [] if isinstance(r, str) and r}),
        'readOnly': True,
        'assigned': True,   # checked here by stable ID: the mark Home and My tasks require
    }


def merge(items):
    """Items without repeats: the first of each canonical key or shared reference wins (pass Chaser first)."""
    out, seen = [], set()
    for item in items:
        if not item:
            continue
        marks = {item['key'], *item['refs']}
        if marks & seen:
            continue
        seen |= marks
        out.append(item)
    return out


def status():
    """Each outside source's state for Home. None is connected in this version; nothing pretends otherwise."""
    return [{'name': name, 'state': 'not-connected',
             'detail': f'{name} isn’t connected to Media Tools yet.'} for name in SOURCES]


def remote_items():
    """This person's work from connected sources. Empty until a source adapter is built and authorised."""
    return []
