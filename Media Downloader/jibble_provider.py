"""Where clock events live: one provider contract, the local log behind it, and a DISABLED Jibble adapter.

The shipped app only ever uses the local provider (timeclock.py through POST /timeclock). Nothing here opens a
network connection: the Jibble adapter takes an injected transport, the app never builds one,
GET /timeclock/provider only reports "Local only" and POST /timeclock/provider refuses every action. Tests drive the adapter through a fake transport with
synthetic fixtures (test/fixtures/jibble). docs/jibble-activation.md lists what is left before a live switch-on.

The contract (both providers):
  capabilities()                 {action: {'supported': bool, 'reason': str}} for in, break, resume, out,
                                 read_identity, read_state, read_entries and preserve_click_time
  identity()                     {'person', 'organization', 'zone', 'source'}
  current()                      snapshot: {'mode', 'since', 'last', 'source', 'local_revision', 'fetched_at'}
  entries(start_date, end_date)  {'events', 'open_before', 'source'}: dates are ISO days in the reporting zone,
                                 end exclusive; open_before is the 'in' of a shift still open at the start
  submit(transition, ...)        {'confirmation', 'event', 'pending', 'clicked_at', 'recorded_at'}

A normalized event: {'id', 'remote_id', 'type', 'at', 'utc', 'local_date', 'local_time', 'zone', 'source',
'confirmation', 'raw_type'}. 'at' is UTC epoch milliseconds; 'id' is provider-prefixed ('local:', 'jibble:') and
'remote_id' is Jibble's own id (None for local events). The local revision ('local_revision') is the
timeclock.json counter and is never used as, or mixed with, a remote identity. Errors are ProviderError with a
'kind' from ProviderError.KINDS. Chaser, Calendar and the activity log are not touched by any of this.

What the Jibble docs (https://docs.api.jibble.io/, one page) confirm, by section:
  "Get Access Token": OAuth 2.0 client credentials, POST https://identity.prod.jibble.io/connect/token,
      form-encoded grant_type/client_id/client_secret; the reply carries access_token, expires_in, token_type,
      organizationId and personId. Client ID and secret are created by the organization owner.
  "Get Organization Info": GET https://workspace.prod.jibble.io/v1/Organizations, settings such as
      ICultureSettings/TimeZone, ICalculationSettings/TimeSheetTimeZone and ITimeTrackingSettings/*.
  "Get Members": GET https://workspace.prod.jibble.io/v1/People with OData $select/$filter/$skip/$top/$count.
  "List of raw Time Entries": GET https://time-tracking.prod.jibble.io/v1/TimeEntries; filter on belongsToDate,
      personId and status ne 'Archived'; $orderby=time asc; $skip/$top pagination; @odata.count; fields id,
      type ('In'/'Out'), time (UTC), localTime (with offset) and belongsToDate.
  "Clock In" / "Clock Out": POST https://time-tracking.prod.jibble.io/v1/TimeEntries with a client-made id,
      personId, type 'In' or 'Out' and clientType; 200 with no body. No time field is documented.
  Rate limits: X-Rate-Limit-Limit / -Remaining / -Reset response headers ("Get Total Count of People...").
Not documented, so unsupported or unverified here: starting or ending a break through the API, setting the
time of a punch, whether a repeated id is refused, the shape of People(id)/LatestTimeEntry, error bodies,
the largest $top, and filtering TimeEntries by id or ordering by time desc (standard OData, not shown).
"""
import json
import re
import uuid
from datetime import date, datetime, timezone
from urllib.parse import quote, urlencode

DOCS = 'https://docs.api.jibble.io/'
# The shipped app never makes a live transport. Switching on needs docs/jibble-activation.md done first.
JIBBLE_ENABLED = False
HOSTS = {
    'identity': 'https://identity.prod.jibble.io',
    'workspace': 'https://workspace.prod.jibble.io',
    'tracking': 'https://time-tracking.prod.jibble.io',
}
TRANSITIONS = ('in', 'break', 'resume', 'out')
AFTER = {'in': 'working', 'break': 'break', 'resume': 'working', 'out': 'off'}
ALLOWED = {'off': ('in',), 'working': ('break', 'out'), 'break': ('resume', 'out')}
JIBBLE_TYPES = {'In': 'in', 'Out': 'out'}          # the only two types the docs show
PAGE_SIZE = 100                                    # the docs' example $top; the maximum isn't documented
MAX_PAGES = 50
STALE_MS = 5 * 60000
ENTRY_FIELDS = 'id,type,time,localTime,belongsToDate,personId'
NOT_DOCUMENTED_BREAK = ('Jibble’s API docs show only In and Out time entries, with no documented way to start '
                        'or end a break. Use Jibble itself for breaks.')
NOT_DOCUMENTED_TIME = ('Jibble’s API docs don’t show a way to send the time of a punch, so Jibble records the '
                       'moment it receives it.')
LOCAL_ONLY_DETAIL = 'Hours stay on this Mac and are never sent to Jibble. Enter them in Jibble yourself.'
UNAVAILABLE = 'Connecting to Jibble isn’t available in this version. Hours stay on this Mac.'


class ProviderError(Exception):
    KINDS = ('offline', 'timeout', 'auth_expired', 'forbidden', 'missing_fields', 'rate_limited', 'not_found',
             'conflict', 'rejected', 'server', 'invalid_response', 'unsupported', 'disabled', 'busy')

    def __init__(self, kind, message, *, status=None, retry_at=None, fields=(), remote=None):
        assert kind in self.KINDS, kind
        super().__init__(message)
        self.kind, self.message, self.status = kind, message, status
        self.retry_at, self.fields, self.remote = retry_at, tuple(fields), remote

    def as_dict(self):
        return {'kind': self.kind, 'message': self.message, 'status': self.status, 'retry_at': self.retry_at,
                'fields': list(self.fields)}


class Offline(Exception):
    """Raised by a transport when the request certainly never left this Mac (no network, refused)."""


class TimedOut(Exception):
    """Raised by a transport when a request was sent but no reply came: it may or may not have been applied."""


# ---- shared pieces ---------------------------------------------------------------------------------------

def utc_ms(text):
    """Epoch milliseconds from an ISO 8601 instant with Z or an offset."""
    if not isinstance(text, str) or not re.match(r'\d{4}-\d\d-\d\dT', text):
        raise ProviderError('invalid_response', 'Jibble sent a time that couldn’t be read.')
    try:
        moment = datetime.fromisoformat(text.replace('Z', '+00:00'))
    except ValueError:
        raise ProviderError('invalid_response', 'Jibble sent a time that couldn’t be read.') from None
    if moment.tzinfo is None:
        raise ProviderError('invalid_response', 'Jibble sent a time without a zone.')
    return round(moment.timestamp() * 1000)


def iso(ms):
    moment = datetime.fromtimestamp(ms / 1000, timezone.utc)
    text = moment.strftime('%Y-%m-%dT%H:%M:%S')
    return text + (f'.{ms % 1000:03d}' if ms % 1000 else '') + 'Z'


def capability(supported, reason=''):
    return {'supported': bool(supported), 'reason': '' if supported else reason}


def mode_after(events):
    """off, working, break, or unknown when the last event isn't one this app understands."""
    if not events:
        return 'off'
    return AFTER.get(events[-1]['type'], 'unknown')


def split_open(events, start_ms):
    """(the 'in' of a shift still open at start_ms or None, the events from start_ms on)."""
    opened = None
    for e in events:
        if e['at'] >= start_ms:
            break
        if e['type'] == 'in':
            opened = e
        elif e['type'] == 'out':
            opened = None
    return opened, [e for e in events if e['at'] >= start_ms]


def snapshot(events, source, now_ms, *, local_revision=None):
    current = mode_after(events)
    since = None
    if current in ('working', 'break'):
        since = next((e['at'] for e in reversed(events) if e['type'] == 'in'), None)
    return {'mode': current, 'since': since, 'last': events[-1] if events else None, 'source': source,
            'local_revision': local_revision, 'fetched_at': now_ms}


# ---- the local log ---------------------------------------------------------------------------------------

class LocalProvider:
    """timeclock.json through an injected handle(change) -> {'revision', 'events': [{'type', 'at'}]} (the
    server passes its time_clock). Everything is supported; confirmation means saved on this Mac, nothing more."""
    name = 'local'

    def __init__(self, handle, *, tz=None, clock=None):
        self.handle, self.tz = handle, tz
        self.clock = clock or (lambda: round(datetime.now(timezone.utc).timestamp() * 1000))

    def capabilities(self):
        caps = {t: capability(True) for t in TRANSITIONS}
        caps.update(read_identity=capability(True), read_state=capability(True), read_entries=capability(True),
                    preserve_click_time=capability(True))
        return caps

    def identity(self):
        return {'person': None, 'organization': None, 'zone': self._zone_name(), 'source': 'local'}

    def _zone_name(self):
        return str(self.tz) if self.tz else 'This Mac'

    def _local(self, ms):
        moment = datetime.fromtimestamp(ms / 1000, self.tz) if self.tz else datetime.fromtimestamp(ms / 1000)
        return moment

    def _day_start(self, day):
        moment = datetime(day.year, day.month, day.day, tzinfo=self.tz)
        return round(moment.timestamp() * 1000)   # naive: this Mac's zone, daylight saving included

    def _events(self, state):
        seen, out = {}, []
        for e in state.get('events') or []:
            kind, at = e.get('type'), e.get('at')
            if kind not in TRANSITIONS or type(at) is not int:
                continue
            key = f'{kind}:{at}'
            seen[key] = seen.get(key, 0) + 1
            local = self._local(at)
            out.append({'id': f'local:{key}:{seen[key]}', 'remote_id': None, 'type': kind, 'at': at, 'utc': iso(at),
                        'local_date': local.date().isoformat(), 'local_time': local.isoformat(timespec='seconds'),
                        'zone': self._zone_name(), 'source': 'local', 'confirmation': 'saved_on_this_mac',
                        'raw_type': kind})
        return out

    def current(self):
        state = self.handle({})
        return snapshot(self._events(state), 'local', self.clock(), local_revision=state.get('revision'))

    def entries(self, start_date, end_date):
        start, end = self._day_start(date.fromisoformat(start_date)), self._day_start(date.fromisoformat(end_date))
        events = self._events(self.handle({}))
        opened, rest = split_open(events, start)
        return {'events': [e for e in rest if e['at'] < end], 'open_before': opened, 'source': 'local'}

    def submit(self, transition, *, clicked_at, expected_revision):
        if transition not in TRANSITIONS:
            raise ProviderError('unsupported', 'Unknown time clock action.')
        try:
            state = self.handle({'revision': expected_revision, 'add': {'type': transition, 'at': clicked_at}})
        except ValueError as e:
            raise ProviderError('conflict', str(e)) from None
        events = self._events(state)
        return {'confirmation': 'saved_on_this_mac', 'event': events[-1] if events else None, 'pending': None,
                'clicked_at': clicked_at, 'recorded_at': clicked_at, 'local_revision': state.get('revision')}


def local_status():
    """What Settings shows in the shipped app: always Local only. There is no connected state to report."""
    return {
        'provider': 'local', 'connection': 'local_only', 'label': 'Local only', 'detail': LOCAL_ONLY_DETAIL,
        'jibble': {'available': JIBBLE_ENABLED, 'reason': UNAVAILABLE, 'docs': DOCS},
        'person': None, 'organization': None, 'sync': None, 'writes': False, 'actions': [],
    }


def action_reply(request):
    """POST /timeclock/provider: setup, verify, refresh, disconnect and every other action are refused in this
    version. The status is a read (GET /timeclock/provider), so opening Settings never counts as a change."""
    raise ValueError(UNAVAILABLE)


# ---- Jibble ----------------------------------------------------------------------------------------------

def odata_query(params):
    """Encode OData options the way the docs' curl examples do: $ as %24, spaces %20, quotes %27, parens kept."""
    return urlencode(params, quote_via=quote, safe='()')


def _guid(value, what):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}', value):
        raise ProviderError('invalid_response' if what == 'reply' else 'missing_fields', f'Not a Jibble id: {what}.')
    return value


def _day(value):
    return date.fromisoformat(value).isoformat()


class JibbleAdapter:
    """Jibble's documented endpoints, through transport(request) -> {'status', 'headers', 'body'}.

    A request is {'method', 'url', 'headers', 'body'} (body bytes or None). The transport raises Offline when
    nothing was sent and TimedOut when the reply is lost. settings: {'activity_id', 'project_id', 'location_id',
    'client_type'} as agreed with the organization (docs/jibble-activation.md). Tokens stay in memory only."""
    name = 'jibble'

    def __init__(self, transport, *, settings=None, hosts=None, clock=None, new_id=None):
        if transport is None:
            raise ProviderError('disabled', UNAVAILABLE)
        self.transport = transport
        self.settings = dict(settings or {})
        self.hosts = dict(hosts or HOSTS)
        self.clock = clock or (lambda: round(datetime.now(timezone.utc).timestamp() * 1000))
        self.new_id = new_id or (lambda: str(uuid.uuid4()))
        self._token = None
        self._credentials = None
        self.token_info = None
        self.org = None
        self.zone = None

    def __repr__(self):
        return f'<JibbleAdapter person={self.token_info and self.token_info.get("personId")}>'

    # transport and errors

    def _send(self, method, host, path, *, params=None, json_body=None, form=None, auth=True):
        url = self.hosts[host] + path + ('?' + odata_query(params) if params else '')
        headers = {'Accept': 'application/json'}
        body = None
        if form is not None:
            headers['Content-Type'] = 'application/x-www-form-urlencoded'
            body = urlencode(form).encode()
        elif json_body is not None:
            headers['Content-Type'] = 'application/json'
            body = json.dumps(json_body, separators=(',', ':')).encode()
        if auth:
            if not self._token:
                raise ProviderError('auth_expired', 'Sign in to Jibble again.')
            headers['Authorization'] = 'Bearer ' + self._token
        try:
            reply = self.transport({'method': method, 'url': url, 'headers': headers, 'body': body})
        except Offline:
            raise ProviderError('offline', 'Can’t reach Jibble. Check the internet connection.') from None
        except TimedOut:
            raise ProviderError('timeout', 'Jibble didn’t answer in time.') from None
        status = reply.get('status')
        text = reply.get('body') or b''
        if isinstance(status, int) and 200 <= status < 300:
            if not text.strip():
                return None
            try:
                return json.loads(text)
            except ValueError:
                raise ProviderError('invalid_response', 'Jibble sent a reply that couldn’t be read.',
                                    status=status) from None
        raise self._error(status, reply.get('headers') or {}, text)

    @staticmethod
    def _error(status, headers, text):
        try:
            data = json.loads(text) if text else {}
        except ValueError:
            data = {}
        said = ''
        if isinstance(data, dict):
            said = data.get('error_description') or data.get('message') or data.get('error') or ''
            if isinstance(said, dict):
                said = said.get('message') or ''
        said = str(said)[:200]
        lower = {str(k).lower(): v for k, v in headers.items()}
        if status == 401:
            return ProviderError('auth_expired', 'Jibble needs you to sign in again.', status=status)
        if status == 403:
            return ProviderError('forbidden', 'This Jibble account isn’t allowed to do that.', status=status)
        if status == 404:
            return ProviderError('not_found', 'Jibble couldn’t find that.', status=status)
        if status == 409:
            return ProviderError('conflict', said or 'Jibble already has a different change.', status=status)
        if status == 429:
            retry = lower.get('x-rate-limit-reset') or lower.get('retry-after')
            return ProviderError('rate_limited', 'Jibble asked to slow down. Try again shortly.', status=status,
                                 retry_at=retry)
        if isinstance(status, int) and 400 <= status < 500:
            return ProviderError('rejected', 'Jibble refused that' + (f': {said}' if said else '.'), status=status)
        return ProviderError('server', 'Jibble had a problem. Try again shortly.', status=status)

    def _read(self, *args, **kw):
        """A read retried once after getting a new token, if a 401 came back and credentials are at hand."""
        try:
            return self._send(*args, **kw)
        except ProviderError as e:
            if e.kind != 'auth_expired' or not self._credentials:
                raise
            try:
                self.sign_in(*self._credentials)
            except ProviderError as again:
                if again.kind in ('rejected', 'auth_expired', 'forbidden'):
                    raise ProviderError('auth_expired', 'Jibble needs you to sign in again.',
                                        status=again.status) from None
                raise
            return self._send(*args, **kw)

    # identity

    def sign_in(self, client_id, client_secret):
        """Get Access Token (client credentials). The secret is used for this one request and kept only in this
        object's memory so a read can re-sign once; nothing writes it anywhere."""
        if not client_id or not client_secret:
            raise ProviderError('missing_fields', 'Enter the Jibble API client ID and secret.',
                                fields=[f for f, v in (('client_id', client_id), ('client_secret', client_secret))
                                        if not v])
        reply = self._send('POST', 'identity', '/connect/token', auth=False,
                           form={'grant_type': 'client_credentials', 'client_id': client_id,
                                 'client_secret': client_secret})
        if not isinstance(reply, dict) or not reply.get('access_token'):
            raise ProviderError('invalid_response', 'Jibble didn’t return a sign-in token.')
        self._token = reply['access_token']
        self._credentials = (client_id, client_secret)
        self.token_info = {k: reply.get(k) for k in ('expires_in', 'token_type', 'organizationId', 'personId')}
        return dict(self.token_info)

    def sign_out(self):
        self._token = self._credentials = self.token_info = self.org = self.zone = None

    def organization(self):
        reply = self._read('GET', 'workspace', '/v1/Organizations')
        orgs = reply.get('value') if isinstance(reply, dict) else None
        if not isinstance(orgs, list) or not orgs:
            raise ProviderError('invalid_response', 'Jibble didn’t return an organization.')
        wanted = (self.token_info or {}).get('organizationId')
        org = next((o for o in orgs if o.get('id') == wanted), None) if wanted else (orgs[0] if len(orgs) == 1 else None)
        if org is None:
            raise ProviderError('conflict', 'This sign-in belongs to a different Jibble organization.')
        self.org = org
        self.zone = org.get('ICalculationSettings/TimeSheetTimeZone') or org.get('ICultureSettings/TimeZone')
        return {'id': org.get('id'), 'name': org.get('name'), 'zone': self.zone,
                'culture_zone': org.get('ICultureSettings/TimeZone'), 'status': org.get('status')}

    def person(self, person_id):
        _guid(person_id, 'person')
        reply = self._read('GET', 'workspace', '/v1/People',
                           params={'$filter': f'id eq {person_id}', '$select': 'id,fullName,email'})
        people = reply.get('value') if isinstance(reply, dict) else None
        match = [p for p in people or [] if p.get('id') == person_id]
        if len(match) != 1:
            raise ProviderError('not_found', 'Jibble couldn’t find this person.')
        return {'id': person_id, 'name': match[0].get('fullName'), 'email': match[0].get('email')}

    def identity(self):
        if not self.token_info:
            raise ProviderError('auth_expired', 'Sign in to Jibble first.')
        org = self.organization()
        person = self.person(self.token_info.get('personId'))
        return {'person': person, 'organization': org, 'zone': self.zone, 'source': 'jibble'}

    # what can be done

    def capabilities(self):
        org = self.org or {}
        blockers = []
        if org.get('ITimeTrackingSettings/IsActivityRequired') and not self.settings.get('activity_id'):
            blockers.append(('activity_id', 'Your Jibble organization requires an activity for each clock-in.'))
        if org.get('ITimeTrackingSettings/IsLocationRequired') and not self.settings.get('location_id'):
            blockers.append(('location_id', 'Your Jibble organization requires a location for each clock-in.'))
        if org.get('ITimeTrackingSettings/IsSelfieRequired'):
            blockers.append(('selfie', 'Your Jibble organization requires a selfie, which this app can’t take.'))
        devices = org.get('ITimeTrackingSettings/AllowedDevices')
        client = self.settings.get('client_type', 'Web')
        if isinstance(devices, list) and client not in devices:
            blockers.append(('client_type', f'Your Jibble organization doesn’t allow {client} clock-ins.'))
        signed = bool(self.token_info)
        write = capability(signed and not blockers,
                           blockers[0][1] if blockers else 'Sign in to Jibble and confirm the account first.')
        out = capability(signed and not any(f == 'selfie' or f == 'client_type' for f, _ in blockers),
                         next((r for f, r in blockers if f in ('selfie', 'client_type')), 'Sign in to Jibble first.'))
        read = capability(signed, 'Sign in to Jibble first.')
        caps = {'in': write, 'out': out, 'break': capability(False, NOT_DOCUMENTED_BREAK),
                'resume': capability(False, NOT_DOCUMENTED_BREAK), 'read_identity': read, 'read_state': read,
                'read_entries': read, 'preserve_click_time': capability(False, NOT_DOCUMENTED_TIME)}
        caps['missing_fields'] = [f for f, _ in blockers]
        return caps

    # reading

    def _event(self, raw):
        if not isinstance(raw, dict):
            raise ProviderError('invalid_response', 'Jibble sent an entry that couldn’t be read.')
        remote = _guid(raw.get('id'), 'reply')
        at = utc_ms(raw.get('time'))
        kind = JIBBLE_TYPES.get(raw.get('type'), 'unknown')
        return {'id': 'jibble:' + remote, 'remote_id': remote, 'type': kind, 'at': at, 'utc': iso(at),
                'local_date': raw.get('belongsToDate'), 'local_time': raw.get('localTime'), 'zone': self.zone,
                'source': 'jibble', 'confirmation': 'confirmed', 'raw_type': raw.get('type')}

    def _collection(self, params):
        """Every page of a TimeEntries query ($skip/$top), oldest first as ordered."""
        out, skip = [], 0
        for _ in range(MAX_PAGES):
            reply = self._read('GET', 'tracking', '/v1/TimeEntries',
                               params={**params, '$count': 'true', '$skip': str(skip), '$top': str(PAGE_SIZE)})
            rows = reply.get('value') if isinstance(reply, dict) else None
            if not isinstance(rows, list):
                raise ProviderError('invalid_response', 'Jibble sent entries that couldn’t be read.')
            out += [self._event(r) for r in rows]
            skip += len(rows)
            count = reply.get('@odata.count')
            if len(rows) < PAGE_SIZE or (isinstance(count, int) and skip >= count):
                return out
        raise ProviderError('invalid_response', 'Too many Jibble entries for one request. Choose fewer days.')

    def _latest(self, person_id, before_date=None):
        _guid(person_id, 'person')
        where = f"personId eq {person_id} and status ne 'Archived'"
        if before_date:
            where += f' and belongsToDate lt {_day(before_date)}'
        reply = self._read('GET', 'tracking', '/v1/TimeEntries',
                           params={'$filter': f'({where})', '$orderby': 'time desc', '$top': '1',
                                   '$select': ENTRY_FIELDS})
        rows = reply.get('value') if isinstance(reply, dict) else None
        if not isinstance(rows, list):
            raise ProviderError('invalid_response', 'Jibble sent entries that couldn’t be read.')
        return self._event(rows[0]) if rows else None

    def entries(self, person_id, start_date, end_date):
        _guid(person_id, 'person')
        where = (f'personId eq {person_id} and belongsToDate ge {_day(start_date)} and '
                 f"belongsToDate lt {_day(end_date)} and status ne 'Archived'")
        events = self._collection({'$filter': f'({where})', '$orderby': 'time asc', '$select': ENTRY_FIELDS})
        before = self._latest(person_id, start_date)
        return {'events': events, 'open_before': before if before and before['type'] == 'in' else None,
                'source': 'jibble'}

    def current(self, person_id):
        last = self._latest(person_id)
        events = [last] if last else []
        return snapshot(events, 'jibble', self.clock())

    def find(self, person_id, event_id):
        _guid(event_id, 'event')
        reply = self._read('GET', 'tracking', '/v1/TimeEntries',
                           params={'$filter': f'(id eq {event_id} and personId eq {person_id})',
                                   '$select': ENTRY_FIELDS})
        rows = reply.get('value') if isinstance(reply, dict) else None
        if not isinstance(rows, list):
            raise ProviderError('invalid_response', 'Jibble sent entries that couldn’t be read.')
        return self._event(rows[0]) if rows else None

    # writing

    def body(self, person_id, transition, event_id):
        """The documented Clock In / Clock Out body. Only the fields shown in the docs; optional ones only when
        the organization's setup supplies them."""
        if transition not in ('in', 'out'):
            raise ProviderError('unsupported', NOT_DOCUMENTED_BREAK)
        payload = {'id': event_id, 'personId': person_id, 'type': 'In' if transition == 'in' else 'Out',
                   'clientType': self.settings.get('client_type', 'Web')}
        if transition == 'in':
            for key, field in (('activity_id', 'activityId'), ('project_id', 'projectId'),
                               ('location_id', 'locationId')):
                if self.settings.get(key):
                    payload[field] = self.settings[key]
        return payload

    def submit(self, person_id, transition, *, clicked_at, expected, event_id=None):
        """One punch. Reads Jibble's state first (a phone punch may have moved it), sends once, then reads the
        entry back by its id. A lost reply is 'uncertain' with a pending record: reconcile() before any retry."""
        caps = self.capabilities()
        if not caps.get(transition, {}).get('supported'):
            reason = caps.get(transition, {}).get('reason') or 'Not available.'
            raise ProviderError('missing_fields' if caps['missing_fields'] and transition in ('in', 'out')
                                else 'unsupported', reason, fields=caps['missing_fields'])
        state = self.current(person_id)
        if state['mode'] != expected or transition not in ALLOWED.get(expected, ()):
            raise ProviderError('conflict', 'Jibble’s clock changed elsewhere. It has been refreshed.', remote=state)
        event_id = event_id or self.new_id()
        pending = {'event_id': event_id, 'transition': transition, 'expected': expected, 'clicked_at': clicked_at,
                   'person_id': person_id}
        try:
            self._send('POST', 'tracking', '/v1/TimeEntries', json_body=self.body(person_id, transition, event_id))
        except ProviderError as e:
            if e.kind in ('timeout', 'server'):
                return {'confirmation': 'uncertain', 'event': None, 'pending': pending, 'clicked_at': clicked_at,
                        'recorded_at': None, 'error': e.as_dict()}
            raise
        return self._confirm(pending)

    def _confirm(self, pending):
        try:
            found = self.find(pending['person_id'], pending['event_id'])
        except ProviderError as e:
            return {'confirmation': 'uncertain', 'event': None, 'pending': pending,
                    'clicked_at': pending['clicked_at'], 'recorded_at': None, 'error': e.as_dict()}
        if found is None:
            return {'confirmation': 'uncertain', 'event': None, 'pending': pending,
                    'clicked_at': pending['clicked_at'], 'recorded_at': None, 'error': None}
        return {'confirmation': 'confirmed', 'event': found, 'pending': None, 'clicked_at': pending['clicked_at'],
                'recorded_at': found['at'], 'error': None}

    def reconcile(self, pending):
        """After an uncertain write: 'applied' (the entry is there), 'not_applied' (absent and Jibble still in the
        state the punch expected, so a retry is safe) or 'superseded' (absent and the state moved on). A failed
        read raises, and the write stays uncertain."""
        found = self.find(pending['person_id'], pending['event_id'])
        if found:
            return {'outcome': 'applied', 'event': found, 'state': None}
        state = self.current(pending['person_id'])
        return {'outcome': 'not_applied' if state['mode'] == pending['expected'] else 'superseded', 'event': None,
                'state': state}


# ---- Settings flow and sync states -----------------------------------------------------------------------

class NoSecretStore:
    """The shipped app's secret store: none. Secrets will live in the macOS Keychain behind a narrow native
    bridge (docs/jibble-activation.md); never in web storage, preferences, logs, timeclock.json or the repo."""

    def read(self, name):
        raise ProviderError('disabled', UNAVAILABLE)

    write = delete = read


class Connection:
    """Settings › Jibble connection and the clock's sync state, on top of a JibbleAdapter.

    connection: local_only -> signed_in (identity shown, waiting for the person to confirm it) -> verified
    (reads on) -> writes_on (only after an explicit confirm). disconnect() returns to local_only.
    sync: loading, fresh, stale, saving, confirmed, offline, auth_expired, forbidden, missing_fields,
    rate_limited, uncertain or error. A remote failure never falls back to the local log: this object has no
    access to it at all."""
    SECRET_NAMES = ('jibble.client_id', 'jibble.client_secret')

    def __init__(self, make_adapter, secrets, *, clock):
        self.make_adapter, self.secrets, self.clock = make_adapter, secrets, clock
        self._reset()

    def _reset(self):
        self.adapter = None
        self.connection = 'local_only'
        self.identity = None
        self.writes = False
        self.sync = None
        self.error = None
        self.snapshot = None
        self.pending = None
        self.retry_at = None
        self.failed_at = 0
        self.last_result = None
        self.generation = 0     # bumped by every write, so a read that started before it is dropped

    # setup

    def setup(self, client_id, client_secret):
        self.adapter = self.make_adapter()
        self.sync, self.error = 'loading', None
        try:
            self.adapter.sign_in(client_id, client_secret)
            self.identity = self.adapter.identity()
        except ProviderError as e:
            self.adapter = None
            self._fail(e)
            return self.status()
        self.secrets.write(self.SECRET_NAMES[0], client_id)
        self.secrets.write(self.SECRET_NAMES[1], client_secret)
        self.connection, self.sync = 'signed_in', None
        return self.status()

    def verify(self, person_id):
        """The person confirms the account shown is theirs. Only then are reads used."""
        if self.connection != 'signed_in' or not self.identity:
            raise ProviderError('conflict', 'Sign in to Jibble first.')
        if person_id != self.identity['person']['id']:
            raise ProviderError('conflict', 'That isn’t the account Jibble signed in as. Check and try again.')
        self.connection = 'verified'
        return self.refresh()

    def enable_writes(self, confirm=False):
        if self.connection != 'verified' or not confirm:
            raise ProviderError('conflict', 'Confirm the Jibble account before clocking in from this Mac.')
        caps = self.adapter.capabilities()
        if not (caps['in']['supported'] or caps['out']['supported']):
            raise ProviderError('missing_fields', caps['in']['reason'], fields=caps['missing_fields'])
        self.writes = True
        self.connection = 'writes_on'
        return self.status()

    def reauthorize(self):
        """After expired sign-in: sign in again with the stored client, and read the identity again. A different
        person or organization goes back to signed_in, to be confirmed afresh."""
        if self.connection == 'local_only':
            return self.status()
        before = self.identity
        try:
            self.adapter.sign_in(self.secrets.read(self.SECRET_NAMES[0]), self.secrets.read(self.SECRET_NAMES[1]))
            self.identity = self.adapter.identity()
        except ProviderError as e:
            self._fail(e)
            return self.status()
        same = (before and self.identity['person']['id'] == before['person']['id']
                and self.identity['organization']['id'] == before['organization']['id'])
        if not same:
            self.connection, self.writes, self.snapshot = 'signed_in', False, None
            self.sync, self.error = None, None
            return self.status()
        self.sync, self.error = None, None
        return self.refresh()

    def disconnect(self):
        for name in self.SECRET_NAMES:
            self.secrets.delete(name)
        if self.adapter:
            self.adapter.sign_out()
        self._reset()
        return self.status()

    # reading

    def refresh(self):
        if self.connection not in ('verified', 'writes_on'):
            return self.status()
        started = self.generation
        self.sync = 'loading' if self.snapshot is None else self.sync
        try:
            state = self.adapter.current(self.identity['person']['id'])
        except ProviderError as e:
            self._fail(e)
            return self.status()
        if self.generation != started:
            return self.status()     # a write finished meanwhile: this older read must not replace it
        self.snapshot, self.error = state, None
        if self.pending is None:
            self.sync = 'fresh'
        return self.status()

    def foreground(self):
        """The window came back: what was shown may be old, so mark it and read again."""
        if self.snapshot is not None and self.sync == 'fresh':
            self.sync = 'stale'
        return self.refresh()

    def tick(self):
        if self.snapshot and self.sync == 'fresh' and self.clock() - self.snapshot['fetched_at'] > STALE_MS:
            self.sync = 'stale'
        return self.status()

    # writing

    def submit(self, transition):
        clicked_at = self.clock()
        if not self.writes:
            raise ProviderError('disabled', 'Clocking in to Jibble from this Mac isn’t turned on.')
        if self.pending:
            raise ProviderError('busy', 'Checking whether the last punch reached Jibble. Wait or check again.')
        if self.sync == 'rate_limited' and clicked_at < self._retry_ms():
            raise ProviderError('rate_limited', 'Jibble asked to slow down. Try again shortly.',
                                retry_at=self.retry_at)
        if not self.snapshot:
            raise ProviderError('conflict', 'Jibble’s clock hasn’t been read yet.')
        return self._write(transition, clicked_at, None)

    def _write(self, transition, clicked_at, event_id):
        self.generation += 1
        self.sync = 'saving'
        try:
            result = self.adapter.submit(self.identity['person']['id'], transition, clicked_at=clicked_at,
                                         expected=self.snapshot['mode'], event_id=event_id)
        except ProviderError as e:
            self._fail(e)
            return self.status()
        self.last_result = result
        if result['confirmation'] == 'uncertain':
            self.pending = result['pending']
            self.sync, self.error = 'uncertain', result.get('error')
        else:
            self.pending = None
            self.sync, self.error = 'confirmed', None
            self.snapshot = snapshot([result['event']], 'jibble', self.clock())
        return self.status()

    def reconcile(self):
        """Check what happened to an uncertain punch. Never sends it again by itself."""
        if not self.pending:
            return self.status()
        try:
            found = self.adapter.reconcile(self.pending)
        except ProviderError as e:
            self.error = e.as_dict()     # still uncertain: nothing is resent and nothing is assumed
            return self.status()
        self.generation += 1
        if found['outcome'] == 'applied':
            self.pending = None
            self.snapshot = snapshot([found['event']], 'jibble', self.clock())
            self.sync, self.error = 'confirmed', None
        elif found['outcome'] == 'not_applied':
            self.pending['retryable'] = True
            self.snapshot = found['state']
            self.error = {'kind': 'not_applied', 'message': 'Jibble didn’t record it. Retry, or leave it.'}
        else:
            self.pending = None
            self.snapshot = found['state']
            self.sync = 'fresh'
            self.error = {'kind': 'conflict', 'message': 'Jibble’s clock changed elsewhere. It has been refreshed.'}
        return self.status()

    def retry(self):
        """Resend a punch that reconcile() showed never arrived, with the same id. Jibble stamps its own time."""
        if not self.pending or not self.pending.get('retryable'):
            raise ProviderError('busy', 'Check whether the last punch reached Jibble first.')
        # The record stays until the resend lands: a refused resend can still be retried or discarded.
        pending = self.pending
        return self._write(pending['transition'], pending['clicked_at'], pending['event_id'])

    def discard(self):
        """Leave an unsent punch: nothing is recorded anywhere."""
        if self.pending and self.pending.get('retryable'):
            self.pending = None
            self.sync, self.error = 'fresh', None
        return self.status()

    def _retry_ms(self):
        """When Jibble said to try again: X-Rate-Limit-Reset (an instant, ISO or epoch seconds or milliseconds) or
        Retry-After (seconds); a minute after the refusal when neither could be read."""
        value = self.retry_at
        if isinstance(value, str) and value.strip().isdigit():
            number = int(value.strip())
            if number >= 10 ** 12:
                return number                    # epoch milliseconds
            if number >= 10 ** 9:
                return number * 1000             # epoch seconds
            return self.failed_at + number * 1000
        try:
            return utc_ms(value)
        except ProviderError:
            return self.failed_at + 60000

    def _fail(self, e):
        kinds = {'offline': 'offline', 'timeout': 'offline', 'auth_expired': 'auth_expired',
                 'forbidden': 'forbidden', 'missing_fields': 'missing_fields', 'rate_limited': 'rate_limited'}
        if e.kind == 'conflict' and e.remote:
            self.snapshot, self.sync, self.error = e.remote, 'fresh', e.as_dict()
            return
        self.sync = kinds.get(e.kind, 'error')
        self.error = e.as_dict()
        self.failed_at = self.clock()
        self.retry_at = e.retry_at if e.kind == 'rate_limited' else None
        if e.kind == 'auth_expired' and self.connection == 'writes_on':
            self.writes = False          # back on only after reauthorize() and another explicit confirm
            self.connection = 'verified'
        if self.snapshot is not None:
            self.snapshot = dict(self.snapshot, stale=True)   # still shown, as the last known state

    def status(self):
        """For Settings and the clock. Never holds a token, secret or client id."""
        person = self.identity and self.identity.get('person')
        org = self.identity and self.identity.get('organization')
        labels = {'local_only': 'Local only', 'signed_in': 'Check this account', 'verified': 'Connected, read only',
                  'writes_on': 'Connected'}
        return {
            'provider': 'local' if self.connection == 'local_only' else 'jibble',
            'connection': self.connection, 'label': labels[self.connection],
            'person': person and {'id': person['id'], 'name': person.get('name')},
            'organization': org and {'id': org.get('id'), 'name': org.get('name')},
            'zone': self.identity and self.identity.get('zone'),
            'writes': self.writes, 'sync': self.sync, 'error': self.error, 'retry_at': self.retry_at,
            'pending': self.pending and {k: self.pending.get(k) for k in ('event_id', 'transition', 'clicked_at',
                                                                           'retryable')},
            'snapshot': self.snapshot,
        }
