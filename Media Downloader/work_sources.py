"""Where Home's "My work" list gets work from outside this Mac: the boundary for Chaser and Slack.

Chaser uses the personal v2 API (https://www.trychaser.com/api). It refreshes independently
of planner reads and saves, so an unavailable provider never blocks local work.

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
import http.client
import json
import subprocess
import sys
import threading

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
    """Initial state before the separate personal sync."""
    return [{'name': name, 'state': 'not-connected',
             'detail': f'{name} isn’t connected to Media Tools yet.'} for name in SOURCES]


def remote_items():
    """Local planner responses never contain a copy of Chaser work."""
    return []


# One Keychain password item holds both the Slack member ID and its personal API
# key. Never put the key in arguments, child environments, app state or errors.
def _credentials():
    if sys.platform != 'darwin':
        return None
    result = subprocess.run(['/usr/bin/security', 'find-generic-password', '-s', 'VF Media Chaser',
                             '-a', 'Media Tools', '-w'], capture_output=True, timeout=30)
    if result.returncode == 44:  # errSecItemNotFound
        return None
    member, _, key = result.stdout.decode().strip().partition(':')
    if result.returncode or not re.fullmatch('[UW][A-Z0-9]+', member) or not re.fullmatch(r'[!-~]+', key):
        raise ValueError('Check the VF Media Chaser Keychain entry.')
    return member, key


def _request(key, method, **params):
    # A fixed HTTPS origin, no redirects and no automatic retries of writes.
    conn = http.client.HTTPSConnection('api.trychaser.com', timeout=15)
    try:
        conn.request('POST', '/v2/tasks.' + method, json.dumps(params),
                     {'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError('Chaser unavailable')
        data = json.load(response)
        if data.get('ok') is not True:
            raise ValueError('Chaser rejected request')
        return data
    finally:
        conn.close()


def _assignment(task, member):
    assignee = next((a for a in task['assignees'] if a['id'] == member), None)
    if not assignee:
        raise ValueError('Check the Slack member ID for this key.')
    done = bool(task['completed_at'] or assignee['completed_at'])
    row = normalize(dict(id=task['id'], workspace=member, title=task['summary'],
                         due=task.get('due_date'), link=task.get('link'), assignees=[member],
                         done_by=[member] if done else []), 'Chaser', member)
    if not row:
        raise ValueError('Invalid task')
    ack = assignee.get('has_acknowledged')
    row['acknowledged'] = ack if isinstance(ack, bool) else None
    row['actions'] = []
    if not done and task.get('is_pending_volunteer') is not True:
        if ack is False:
            row['actions'].append('acknowledge')
        row['actions'].append('complete')
    return row


def _assignments(member, key):
    rows, seen, cursor = {}, set(), ''
    while True:
        params = dict(assigned_to_me=True, include_open=True, include_completed=True, limit=50)
        if cursor:
            params['cursor'] = cursor
        data = _request(key, 'list', **params)
        for task in data['tasks']:
            rows[task['id']] = _assignment(task, member)
        cursor = data['response_metadata']['next_cursor']
        if cursor == '':
            return rows
        if not isinstance(cursor, str) or cursor in seen:
            raise ValueError('Incomplete Chaser list')
        seen.add(cursor)


_chaser_lock = threading.Lock()


def chaser(request):
    """Return an authoritative snapshot. Never patch an assignment based on a click."""
    with _chaser_lock:
        try:
            credentials = _credentials()
            if not credentials and request == {}:
                return {'connected': False, 'rows': []}
            member, key = credentials
            rows = _assignments(member, key)
            if request != {}:
                action = request['action']
                task_id, row = next((i, r) for i, r in rows.items() if r['key'] == request['key'])
                if action not in row['actions']:
                    raise ValueError('Action unavailable')
                changed = _request(key, action, task_id=task_id)['task']
                if changed['id'] != task_id:
                    raise ValueError('Wrong task')
                rows = _assignments(member, key)
                confirmed = rows[task_id]['done' if action == 'complete' else 'acknowledged']
                if confirmed is not True:
                    raise ValueError('Unconfirmed')
            return {'connected': True, 'rows': list(rows.values())}
        except Exception:
            # Provider bodies, HTTP exceptions and Keychain output are private.
            if request != {}:
                raise ValueError('Chaser change unconfirmed. Refresh before trying again.') from None
            raise ValueError('Chaser unavailable. Check Keychain, member ID and connection.') from None
