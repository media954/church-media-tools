"""Provider contract, the disabled Jibble adapter and the Settings flow, through a fake transport only.

Nothing here reaches Jibble: every reply is a synthetic fixture (test/fixtures/jibble) shaped like the examples
on https://docs.api.jibble.io/. A pass shows the requests this code would send and how it reads replies of
the documented shape; it says nothing about how the real service answers. See docs/jibble-activation.md.
"""
import io
import json
import re
import tempfile
import unittest
from datetime import timedelta, timezone
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs

import jibble_provider as jp
import server

HERE = Path(__file__).resolve().parent
FIXTURES = HERE / 'test' / 'fixtures' / 'jibble'
PERSON = '11111111-1111-4111-8111-111111111111'
ORG = '22222222-2222-4222-8222-222222222222'
NEW_ID = '44444444-4444-4444-8444-000000000001'
SECRET = 'synthetic-client-secret'
TOKEN = 'synthetic-token-not-real-0001'
NOW = jp.utc_ms('2026-12-15T17:05:00Z')
TRACK = 'https://time-tracking.prod.jibble.io/v1/TimeEntries'


def fixture(name):
    return (FIXTURES / name).read_bytes()


class FakeTransport:
    """Answers only the requests a test expects, in order of the routes added; anything else fails the test."""

    def __init__(self):
        self.routes, self.sent = [], []

    def on(self, method, match, reply, once=True):
        self.routes.append([method, match, reply, once])
        return self

    def __call__(self, request):
        self.sent.append(request)
        for route in self.routes:
            method, match, reply, once = route
            ok = match(request) if callable(match) else match in request['url']
            if request['method'] == method and ok:
                if once:
                    self.routes.remove(route)
                if isinstance(reply, Exception):
                    raise reply
                if callable(reply):
                    reply = reply(request)
                if isinstance(reply, str):
                    return {'status': 200, 'headers': {}, 'body': fixture(reply)}
                return reply
        raise AssertionError(f'unexpected request {request["method"]} {request["url"]}')

    def posts(self):
        return [r for r in self.sent if r['method'] == 'POST' and r['url'].startswith(TRACK)]


def status(code, body=b'', headers=None):
    return {'status': code, 'headers': headers or {}, 'body': body}


def query(request):
    return {k: v[0] for k, v in parse_qs(request['url'].split('?', 1)[1]).items()}


def is_find(request):
    return request['url'].startswith(TRACK) and query(request)['$filter'].startswith('(id eq')


def found(kind='Out', at='2026-12-15T17:05:02Z'):
    """Jibble's copy of the punch this app just sent (NEW_ID), read back by id."""
    row = {'id': NEW_ID, 'personId': PERSON, 'type': kind, 'time': at, 'localTime': None,
           'belongsToDate': '2026-12-15'}
    return status(200, json.dumps({'value': [row]}).encode())


def is_latest(request):
    return request['url'].startswith(TRACK) and query(request).get('$orderby') == 'time desc'


class Clock:
    def __init__(self, at=NOW):
        self.at = at

    def __call__(self):
        return self.at


def signed_in(transport, settings=None, org='organizations.json'):
    transport.on('POST', '/connect/token', 'token.json').on('GET', '/v1/Organizations', org) \
        .on('GET', 'workspace.prod.jibble.io/v1/People', 'people.json')
    adapter = jp.JibbleAdapter(transport, settings=settings, clock=Clock(), new_id=lambda: NEW_ID)
    adapter.sign_in('synthetic-client-id', SECRET)
    adapter.identity()
    return adapter


class Documented(unittest.TestCase):
    """The requests match the docs' examples and documented replies are read correctly."""

    def test_query_encoding_matches_the_docs_curl_example(self):
        # From "List of raw Time Entries": the docs' own curl line, encoded.
        params = {'$count': 'true', '$expand': 'activity($select=id,name,code),project($select=id,name,code),'
                  'person($select=id,groupId,fullname)', '$filter': "(belongsToDate eq 2024-06-13 and status ne 'Archived')",
                  '$orderby': 'time asc', '$skip': '0', '$top': '100',
                  '$select': 'id,type,time,localTime,belongsToDate,personId,projectId,activityId,locationId,note,coordinates,address'}
        docs = ('%24count=true&%24expand=activity(%24select%3Did%2Cname%2Ccode)%2Cproject(%24select%3Did%2Cname%2Ccode)'
                '%2Cperson(%24select%3Did%2CgroupId%2Cfullname)&%24filter=(belongsToDate%20eq%202024-06-13%20and%20status'
                '%20ne%20%27Archived%27)&%24orderby=time%20asc&%24skip=0&%24top=100&%24select=id%2Ctype%2Ctime%2C'
                'localTime%2CbelongsToDate%2CpersonId%2CprojectId%2CactivityId%2ClocationId%2Cnote%2Ccoordinates%2Caddress')
        self.assertEqual(jp.odata_query(params), docs)

    def test_sign_in_sends_client_credentials_as_a_form(self):
        fake = FakeTransport().on('POST', '/connect/token', 'token.json')
        adapter = jp.JibbleAdapter(fake)
        info = adapter.sign_in('synthetic-client-id', SECRET)
        request = fake.sent[0]
        self.assertEqual(request['url'], 'https://identity.prod.jibble.io/connect/token')
        self.assertEqual(request['headers'], {'Accept': 'application/json',
                                              'Content-Type': 'application/x-www-form-urlencoded'})
        self.assertEqual(parse_qs(request['body'].decode()), {'grant_type': ['client_credentials'],
                         'client_id': ['synthetic-client-id'], 'client_secret': [SECRET]})
        self.assertEqual(info, {'expires_in': 2147483647, 'token_type': 'Bearer', 'organizationId': ORG,
                                'personId': PERSON})
        self.assertNotIn(TOKEN, repr(adapter) + json.dumps(info))

    def test_missing_credentials_send_nothing(self):
        fake = FakeTransport()
        with self.assertRaises(jp.ProviderError) as e:
            jp.JibbleAdapter(fake).sign_in('', SECRET)
        self.assertEqual((e.exception.kind, e.exception.fields), ('missing_fields', ('client_id',)))
        self.assertEqual(fake.sent, [])

    def test_identity_reads_the_organization_and_the_token_person(self):
        fake = FakeTransport()
        adapter = signed_in(fake)
        org_request, people_request = fake.sent[1], fake.sent[2]
        self.assertEqual(org_request['url'], 'https://workspace.prod.jibble.io/v1/Organizations')
        self.assertEqual(org_request['headers']['Authorization'], 'Bearer ' + TOKEN)
        self.assertEqual(people_request['url'], 'https://workspace.prod.jibble.io/v1/People?%24filter=id%20eq%20'
                         + PERSON + '&%24select=id%2CfullName%2Cemail')
        self.assertEqual(adapter.zone, 'America/New_York')
        fake.on('GET', '/v1/Organizations', 'organizations.json').on('GET', 'workspace.prod.jibble.io/v1/People',
                                                                     'people.json')
        self.assertEqual(adapter.identity(), {
            'person': {'id': PERSON, 'name': 'Sample Staff', 'email': 'staff@example.invalid'},
            'organization': {'id': ORG, 'name': 'Example Organization', 'zone': 'America/New_York',
                             'culture_zone': 'America/New_York', 'status': 'Active'},
            'zone': 'America/New_York', 'source': 'jibble'})

    def test_an_organization_other_than_the_tokens_is_refused(self):
        other = json.loads(fixture('organizations.json'))
        other['value'][0]['id'] = '99999999-9999-4999-8999-999999999999'
        fake = FakeTransport().on('POST', '/connect/token', 'token.json') \
            .on('GET', '/v1/Organizations', status(200, json.dumps(other).encode()))
        adapter = jp.JibbleAdapter(fake)
        adapter.sign_in('synthetic-client-id', SECRET)
        with self.assertRaises(jp.ProviderError) as e:
            adapter.identity()
        self.assertEqual(e.exception.kind, 'conflict')

    def test_entries_page_through_skip_and_top_and_normalize(self):
        fake = FakeTransport()
        adapter = signed_in(fake)
        fake.on('GET', lambda r: r['url'].startswith(TRACK) and query(r).get('$skip') == '0', 'entries_page1.json')
        fake.on('GET', lambda r: r['url'].startswith(TRACK) and query(r).get('$skip') == '2', 'entries_page2.json')
        fake.on('GET', is_latest, 'latest_in_before_range.json')
        with patch.object(jp, 'PAGE_SIZE', 2):
            result = adapter.entries(PERSON, '2026-12-14', '2026-12-16')
        pages = [query(r) for r in fake.sent[3:5]]
        self.assertEqual(pages[0], {'$filter': f"(personId eq {PERSON} and belongsToDate ge 2026-12-14 and "
                                    "belongsToDate lt 2026-12-16 and status ne 'Archived')", '$orderby': 'time asc',
                                    '$select': 'id,type,time,localTime,belongsToDate,personId', '$count': 'true',
                                    '$skip': '0', '$top': '2'})
        self.assertEqual((pages[1]['$skip'], pages[1]['$top']), ('2', '2'))
        events = result['events']
        self.assertEqual([e['type'] for e in events], ['in', 'out', 'in'])
        first = events[0]
        self.assertEqual(first, {'id': 'jibble:33333333-3333-4333-8333-000000000001',
                                 'remote_id': '33333333-3333-4333-8333-000000000001', 'type': 'in',
                                 'at': jp.utc_ms('2026-12-14T14:00:00Z'), 'utc': '2026-12-14T14:00:00Z',
                                 'local_date': '2026-12-14', 'local_time': '2026-12-14T09:00:00-05:00',
                                 'zone': 'America/New_York', 'source': 'jibble', 'confirmation': 'confirmed',
                                 'raw_type': 'In'})
        self.assertEqual(events[1]['utc'], '2026-12-14T22:30:00.125Z')
        self.assertEqual(events[1]['at'] - first['at'], (8 * 60 + 30) * 60000 + 125)
        # An overnight shift that began before the range is reported, not dropped or counted as in-range.
        self.assertEqual(result['open_before']['local_date'], '2026-12-13')
        latest = query(fake.sent[5])
        self.assertEqual(latest['$filter'], f"(personId eq {PERSON} and status ne 'Archived' and belongsToDate lt 2026-12-14)")
        self.assertEqual(latest['$top'], '1')

    def test_a_closed_shift_before_the_range_is_not_open(self):
        fake = FakeTransport()
        adapter = signed_in(fake)
        fake.on('GET', lambda r: r['url'].startswith(TRACK) and '$skip' in query(r), 'empty.json')
        fake.on('GET', is_latest, 'latest_out.json')
        self.assertEqual(adapter.entries(PERSON, '2026-12-15', '2026-12-16'),
                         {'events': [], 'open_before': None, 'source': 'jibble'})

    def test_pagination_stops_at_a_short_page_and_has_a_limit(self):
        fake = FakeTransport()
        adapter = signed_in(fake)
        endless = json.loads(fixture('entries_page2.json'))
        endless['@odata.count'] = 1000
        fake.on('GET', lambda r: '$skip' in query(r), status(200, json.dumps(endless).encode()), once=False)
        with patch.object(jp, 'PAGE_SIZE', 1), patch.object(jp, 'MAX_PAGES', 3):
            with self.assertRaises(jp.ProviderError) as e:   # every page is full and the count says more
                adapter._collection({'$filter': '(x)'})
        self.assertEqual(e.exception.kind, 'invalid_response')
        self.assertEqual(len(fake.sent), 3 + 3)

    def test_an_unknown_entry_type_is_kept_and_makes_the_state_unknown(self):
        fake = FakeTransport()
        adapter = signed_in(fake)
        fake.on('GET', is_latest, 'entries_unknown_type.json')
        state = adapter.current(PERSON)
        self.assertEqual((state['mode'], state['last']['type'], state['last']['raw_type']),
                         ('unknown', 'unknown', 'SomethingNew'))

    def test_current_state_from_the_latest_entry(self):
        fake = FakeTransport()
        adapter = signed_in(fake)
        fake.on('GET', is_latest, 'latest_in.json').on('GET', is_latest, 'latest_out.json') \
            .on('GET', is_latest, 'empty.json')
        working = adapter.current(PERSON)
        self.assertEqual((working['mode'], working['since']), ('working', jp.utc_ms('2026-12-15T13:45:00Z')))
        self.assertEqual(adapter.current(PERSON)['mode'], 'off')
        self.assertEqual(adapter.current(PERSON)['mode'], 'off')
        self.assertEqual(query(fake.sent[3]), {'$filter': f"(personId eq {PERSON} and status ne 'Archived')",
                                               '$orderby': 'time desc', '$top': '1',
                                               '$select': 'id,type,time,localTime,belongsToDate,personId'})

    def test_capabilities_disable_break_resume_and_click_time_with_reasons(self):
        caps = signed_in(FakeTransport()).capabilities()
        self.assertTrue(caps['in']['supported'] and caps['out']['supported'] and caps['read_entries']['supported'])
        for name in ('break', 'resume'):
            self.assertFalse(caps[name]['supported'])
            self.assertIn('only In and Out', caps[name]['reason'])
        self.assertFalse(caps['preserve_click_time']['supported'])
        self.assertIn('moment it receives it', caps['preserve_click_time']['reason'])
        unsigned = jp.JibbleAdapter(FakeTransport()).capabilities()
        self.assertFalse(any(unsigned[k]['supported'] for k in ('in', 'out', 'read_state')))

    def test_organization_rules_block_clock_in_until_fields_are_mapped(self):
        org = json.loads(fixture('organizations.json'))
        org['value'][0]['ITimeTrackingSettings/IsActivityRequired'] = True
        body = status(200, json.dumps(org).encode())
        caps = signed_in(FakeTransport(), org=body).capabilities()
        self.assertEqual((caps['in']['supported'], caps['out']['supported'], caps['missing_fields']),
                         (False, True, ['activity_id']))
        fake = FakeTransport()
        adapter = signed_in(fake, settings={'activity_id': '55555555-5555-4555-8555-555555555555'}, org=body)
        self.assertTrue(adapter.capabilities()['in']['supported'])
        self.assertEqual(adapter.body(PERSON, 'in', NEW_ID)['activityId'], '55555555-5555-4555-8555-555555555555')
        self.assertNotIn('activityId', adapter.body(PERSON, 'out', NEW_ID))
        for rule, field in (('ITimeTrackingSettings/IsSelfieRequired', 'selfie'),
                            ('ITimeTrackingSettings/IsLocationRequired', 'location_id')):
            changed = json.loads(fixture('organizations.json'))
            changed['value'][0][rule] = True
            caps = signed_in(FakeTransport(), org=status(200, json.dumps(changed).encode())).capabilities()
            self.assertEqual((caps['in']['supported'], caps['missing_fields']), (False, [field]))
        no_web = json.loads(fixture('organizations.json'))
        no_web['value'][0]['ITimeTrackingSettings/AllowedDevices'] = ['Mobile']
        caps = signed_in(FakeTransport(), org=status(200, json.dumps(no_web).encode())).capabilities()
        self.assertFalse(caps['in']['supported'] or caps['out']['supported'])

    def test_a_blocked_or_undocumented_action_sends_nothing(self):
        fake = FakeTransport()
        adapter = signed_in(fake)
        sent = len(fake.sent)
        for action in ('break', 'resume'):
            with self.assertRaises(jp.ProviderError) as e:
                adapter.submit(PERSON, action, clicked_at=NOW, expected='working')
            self.assertEqual(e.exception.kind, 'unsupported')
        self.assertEqual(len(fake.sent), sent)


class Writing(unittest.TestCase):
    def setUp(self):
        self.fake = FakeTransport()
        self.adapter = signed_in(self.fake)

    def test_clock_out_reads_first_posts_the_documented_body_then_reads_it_back(self):
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, status(200)) \
            .on('GET', is_find, found())
        result = self.adapter.submit(PERSON, 'out', clicked_at=NOW, expected='working')
        post = self.fake.posts()[0]
        self.assertEqual(post['url'], TRACK)
        self.assertEqual(post['headers'], {'Accept': 'application/json', 'Content-Type': 'application/json',
                                           'Authorization': 'Bearer ' + TOKEN})
        self.assertEqual(json.loads(post['body']), {'id': NEW_ID, 'personId': PERSON, 'type': 'Out',
                                                    'clientType': 'Web'})
        self.assertEqual(query(self.fake.sent[-1])['$filter'], f'(id eq {NEW_ID} and personId eq {PERSON})')
        self.assertEqual((result['confirmation'], result['recorded_at'] - result['clicked_at']), ('confirmed', 2000))
        self.assertEqual(result['event']['id'], 'jibble:' + NEW_ID)

    def test_a_phone_punch_since_the_last_read_stops_the_write(self):
        self.fake.on('GET', is_latest, 'latest_out_from_phone.json')
        with self.assertRaises(jp.ProviderError) as e:
            self.adapter.submit(PERSON, 'out', clicked_at=NOW, expected='working')
        self.assertEqual((e.exception.kind, e.exception.remote['mode']), ('conflict', 'off'))
        self.assertEqual(self.fake.posts(), [])

    def test_lost_reply_is_uncertain_not_failed(self):
        for failure in (jp.TimedOut(), status(502), status(503)):
            fake = FakeTransport()
            adapter = signed_in(fake)
            fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, failure)
            result = adapter.submit(PERSON, 'out', clicked_at=NOW, expected='working')
            self.assertEqual((result['confirmation'], result['pending']['event_id']), ('uncertain', NEW_ID))
            self.assertEqual(len(fake.posts()), 1)

    def test_accepted_but_not_yet_visible_stays_uncertain(self):
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, status(200)).on('GET', is_find, 'empty.json')
        self.assertEqual(self.adapter.submit(PERSON, 'out', clicked_at=NOW, expected='working')['confirmation'],
                         'uncertain')

    def test_refusals_are_failures_with_kinds(self):
        cases = [(status(400, fixture('refused.json')), 'rejected', 'Synthetic refusal for tests'),
                 (status(401), 'auth_expired', None), (status(403), 'forbidden', None),
                 (status(429, b'', {'X-Rate-Limit-Reset': '2026-12-15T17:05:01.0588326Z'}), 'rate_limited', None),
                 (jp.Offline(), 'offline', None)]
        for reply, kind, said in cases:
            fake = FakeTransport()
            adapter = signed_in(fake)
            fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, reply)
            with self.assertRaises(jp.ProviderError) as e:
                adapter.submit(PERSON, 'out', clicked_at=NOW, expected='working')
            self.assertEqual(e.exception.kind, kind)
            if said:
                self.assertIn(said, e.exception.message)
            if kind == 'rate_limited':
                self.assertEqual(e.exception.retry_at, '2026-12-15T17:05:01.0588326Z')
            self.assertNotIn(TOKEN, e.exception.message)

    def test_reconcile_outcomes(self):
        pending = {'event_id': NEW_ID, 'transition': 'out', 'expected': 'working', 'clicked_at': NOW,
                   'person_id': PERSON}
        self.fake.on('GET', is_find, found())
        self.assertEqual(self.adapter.reconcile(pending)['outcome'], 'applied')
        self.fake.on('GET', is_find, 'empty.json').on('GET', is_latest, 'latest_in.json')
        self.assertEqual(self.adapter.reconcile(pending)['outcome'], 'not_applied')
        self.fake.on('GET', is_find, 'empty.json').on('GET', is_latest, 'latest_out_from_phone.json')
        self.assertEqual(self.adapter.reconcile(pending)['outcome'], 'superseded')
        self.fake.on('GET', is_find, jp.Offline())
        with self.assertRaises(jp.ProviderError):
            self.adapter.reconcile(pending)
        self.assertEqual(self.fake.posts(), [])

    def test_a_read_signs_in_again_once_after_401(self):
        self.fake.on('GET', is_latest, status(401)).on('POST', '/connect/token', 'token.json') \
            .on('GET', is_latest, 'latest_in.json')
        self.assertEqual(self.adapter.current(PERSON)['mode'], 'working')
        self.fake.on('GET', is_latest, status(401)).on('POST', '/connect/token', 'token.json') \
            .on('GET', is_latest, status(401))
        with self.assertRaises(jp.ProviderError) as e:
            self.adapter.current(PERSON)
        self.assertEqual(e.exception.kind, 'auth_expired')


class Secrets:
    """Stands in for the future Keychain bridge in tests: names in, values out, nothing on disk."""

    def __init__(self):
        self.kept = {}

    def read(self, name):
        return self.kept.get(name)

    def write(self, name, value):
        self.kept[name] = value

    def delete(self, name):
        self.kept.pop(name, None)


class SettingsFlow(unittest.TestCase):
    def setUp(self):
        self.fake = FakeTransport()
        self.clock = Clock()
        self.secrets = Secrets()
        self.local_calls = []
        self.conn = jp.Connection(lambda: jp.JibbleAdapter(self.fake, clock=self.clock, new_id=lambda: NEW_ID),
                                  self.secrets, clock=self.clock)

    def connect(self, writes=True, latest='latest_in.json'):
        self.fake.on('POST', '/connect/token', 'token.json').on('GET', '/v1/Organizations', 'organizations.json') \
            .on('GET', 'workspace.prod.jibble.io/v1/People', 'people.json')
        shown = self.conn.setup('synthetic-client-id', SECRET)
        self.assertEqual((shown['connection'], shown['label'], shown['person']['name'], shown['organization']['name']),
                         ('signed_in', 'Check this account', 'Sample Staff', 'Example Organization'))
        self.assertFalse(shown['writes'])
        self.fake.on('GET', is_latest, latest)
        self.assertEqual(self.conn.verify(PERSON)['sync'], 'fresh')
        if writes:
            self.assertEqual(self.conn.enable_writes(confirm=True)['label'], 'Connected')

    def test_full_flow_setup_verify_refresh_disconnect(self):
        self.assertEqual(self.conn.status()['connection'], 'local_only')
        self.connect(writes=False)
        self.assertEqual(self.conn.status()['label'], 'Connected, read only')
        with self.assertRaises(jp.ProviderError):
            self.conn.submit('out')                       # writes stay off until explicitly confirmed
        with self.assertRaises(jp.ProviderError):
            self.conn.enable_writes()                     # no confirm, no writes
        self.conn.enable_writes(confirm=True)
        self.fake.on('GET', is_latest, 'latest_out.json')
        self.assertEqual(self.conn.foreground()['snapshot']['mode'], 'off')
        text = json.dumps(self.conn.status())
        for secret in (SECRET, TOKEN, 'synthetic-client-id'):
            self.assertNotIn(secret, text)
        self.assertEqual(set(self.secrets.kept), {'jibble.client_id', 'jibble.client_secret'})
        done = self.conn.disconnect()
        self.assertEqual((done['connection'], done['label'], done['person'], done['writes'], done['snapshot']),
                         ('local_only', 'Local only', None, False, None))
        self.assertEqual(self.secrets.kept, {})

    def test_verify_refuses_another_account(self):
        self.fake.on('POST', '/connect/token', 'token.json').on('GET', '/v1/Organizations', 'organizations.json') \
            .on('GET', 'workspace.prod.jibble.io/v1/People', 'people.json')
        self.conn.setup('synthetic-client-id', SECRET)
        with self.assertRaises(jp.ProviderError):
            self.conn.verify('99999999-9999-4999-8999-999999999999')
        self.assertEqual(self.conn.status()['connection'], 'signed_in')

    def test_a_failed_setup_keeps_local_only_and_stores_nothing(self):
        self.fake.on('POST', '/connect/token', status(400, b'{"error":"invalid_client"}'))
        shown = self.conn.setup('synthetic-client-id', 'wrong')
        self.assertEqual((shown['connection'], shown['sync'], shown['error']['kind']),
                         ('local_only', 'error', 'rejected'))
        self.assertEqual(self.secrets.kept, {})

    def test_saving_then_confirmed(self):
        self.connect()
        seen = []
        self.fake.on('POST', TRACK, lambda r: (seen.append(self.conn.status()['sync']), status(200))[1])
        self.fake.on('GET', is_latest, 'latest_in.json').on('GET', is_find, found())
        self.assertEqual(self.conn.submit('out')['sync'], 'confirmed')
        self.assertEqual(seen, ['saving'])
        self.assertEqual(self.conn.status()['snapshot']['mode'], 'off')

    def test_timed_out_write_reconciles_before_any_retry(self):
        self.connect()
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, jp.TimedOut())
        self.assertEqual(self.conn.submit('out')['sync'], 'uncertain')
        with self.assertRaises(jp.ProviderError) as e:
            self.conn.submit('out')                        # no second punch while the first is unknown
        self.assertEqual(e.exception.kind, 'busy')
        with self.assertRaises(jp.ProviderError):
            self.conn.retry()                              # no blind replay before reconcile
        self.fake.on('GET', is_find, jp.Offline())
        self.assertEqual(self.conn.reconcile()['sync'], 'uncertain')   # unreadable: still uncertain
        self.fake.on('GET', is_find, 'empty.json').on('GET', is_latest, 'latest_in.json')
        shown = self.conn.reconcile()
        self.assertTrue(shown['pending']['retryable'])
        self.assertEqual(shown['pending']['clicked_at'], NOW)
        self.clock.at = NOW + 70 * 60000
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, status(200)) \
            .on('GET', is_find, found())
        self.assertEqual(self.conn.retry()['sync'], 'confirmed')
        posts = self.fake.posts()
        self.assertEqual([json.loads(p['body'])['id'] for p in posts], [NEW_ID, NEW_ID])   # same identity
        self.assertEqual(self.conn.last_result['clicked_at'], NOW)    # the original click, kept for display

    def test_timed_out_write_that_did_arrive_is_confirmed_without_resending(self):
        self.connect()
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, jp.TimedOut())
        self.conn.submit('out')
        self.fake.on('GET', is_find, found())
        self.assertEqual(self.conn.reconcile()['sync'], 'confirmed')
        self.assertEqual(len(self.fake.posts()), 1)

    def test_timed_out_write_overtaken_by_a_phone_punch_is_dropped(self):
        self.connect()
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, jp.TimedOut())
        self.conn.submit('out')
        self.fake.on('GET', is_find, 'empty.json').on('GET', is_latest, 'latest_out_from_phone.json')
        shown = self.conn.reconcile()
        self.assertEqual((shown['pending'], shown['snapshot']['mode'], shown['error']['kind']),
                         (None, 'off', 'conflict'))
        self.assertEqual(len(self.fake.posts()), 1)

    def test_phone_punch_during_an_open_desktop_session(self):
        self.connect()                                     # desktop shows working since 08:45
        self.fake.on('GET', is_latest, 'latest_out_from_phone.json')
        shown = self.conn.submit('out')
        self.assertEqual((shown['sync'], shown['snapshot']['mode'], shown['error']['kind']), ('fresh', 'off', 'conflict'))
        self.assertEqual(self.fake.posts(), [])

    def test_failure_states(self):
        cases = [(jp.Offline(), 'offline'), (jp.TimedOut(), 'offline'), (status(403), 'forbidden'),
                 (status(429, b'', {'X-Rate-Limit-Reset': '2026-12-15T17:06:00Z'}), 'rate_limited'),
                 (status(500), 'error')]
        for reply, sync in cases:
            self.setUp()
            self.connect()
            before = self.conn.status()['snapshot']
            self.fake.on('GET', is_latest, reply)
            shown = self.conn.refresh()
            self.assertEqual(shown['sync'], sync, reply)
            self.assertEqual(shown['snapshot']['mode'], before['mode'])          # last known state kept...
            self.assertTrue(shown['snapshot'].get('stale'))                      # ...and marked old
            self.assertEqual(shown['provider'], 'jibble')                        # never quietly local

    def test_expired_sign_in_turns_writes_off_until_reauthorized_and_confirmed(self):
        self.connect()
        self.fake.on('GET', is_latest, status(401)).on('POST', '/connect/token', status(400, b'{"error":"invalid_client"}'))
        shown = self.conn.refresh()
        self.assertEqual((shown['sync'], shown['writes'], shown['connection']), ('auth_expired', False, 'verified'))
        self.fake.on('POST', '/connect/token', 'token.json').on('GET', '/v1/Organizations', 'organizations.json') \
            .on('GET', 'workspace.prod.jibble.io/v1/People', 'people.json').on('GET', is_latest, 'latest_in.json')
        shown = self.conn.reauthorize()
        self.assertEqual((shown['sync'], shown['writes'], shown['connection']), ('fresh', False, 'verified'))

    def test_missing_fields_state(self):
        org = json.loads(fixture('organizations.json'))
        org['value'][0]['ITimeTrackingSettings/IsActivityRequired'] = True
        self.fake.on('POST', '/connect/token', 'token.json') \
            .on('GET', '/v1/Organizations', status(200, json.dumps(org).encode())) \
            .on('GET', 'workspace.prod.jibble.io/v1/People', 'people.json').on('GET', is_latest, 'latest_out.json')
        self.conn.setup('synthetic-client-id', SECRET)
        self.conn.verify(PERSON)
        self.conn.enable_writes(confirm=True)                         # clock-out is still possible
        shown = self.conn.submit('in')
        self.assertEqual((shown['sync'], shown['error']['fields']), ('missing_fields', ['activity_id']))
        self.assertEqual(self.fake.posts(), [])

    def test_rate_limit_holds_writes_until_the_reset(self):
        self.connect()
        self.fake.on('GET', is_latest, status(429, b'', {'X-Rate-Limit-Reset': '2026-12-15T17:06:00Z'}))
        self.conn.refresh()
        with self.assertRaises(jp.ProviderError) as e:
            self.conn.submit('out')
        self.assertEqual(e.exception.kind, 'rate_limited')
        self.clock.at = jp.utc_ms('2026-12-15T17:06:01Z')
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, status(200)) \
            .on('GET', is_find, found())
        self.assertEqual(self.conn.submit('out')['sync'], 'confirmed')

    def test_rate_limit_reset_as_epoch_seconds_or_milliseconds(self):
        reset = jp.utc_ms('2026-12-15T17:06:00Z')
        for header in (str(reset // 1000), str(reset)):
            self.setUp()
            self.connect()
            self.fake.on('GET', is_latest, status(429, b'', {'X-Rate-Limit-Reset': header}))
            self.conn.refresh()
            self.assertEqual(self.conn._retry_ms(), reset, header)
        self.setUp()
        self.connect()
        self.fake.on('GET', is_latest, status(429, b'', {'Retry-After': '30'}))
        self.conn.refresh()
        self.assertEqual(self.conn._retry_ms(), self.conn.failed_at + 30000)   # a short count is still seconds

    def test_a_refused_resend_keeps_the_pending_punch(self):
        self.connect()
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, jp.TimedOut())
        self.conn.submit('out')
        self.fake.on('GET', is_find, 'empty.json').on('GET', is_latest, 'latest_in.json')
        self.conn.reconcile()
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, jp.Offline())
        shown = self.conn.retry()
        self.assertEqual(shown['sync'], 'offline')
        self.assertEqual(self.conn.pending['event_id'], NEW_ID)        # still there to retry or discard
        self.assertTrue(self.conn.pending['retryable'])
        self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, status(200)).on('GET', is_find, found())
        self.assertEqual(self.conn.retry()['sync'], 'confirmed')
        self.assertIsNone(self.conn.pending)

    def test_stale_after_a_while_and_on_return_to_the_window(self):
        self.connect()
        self.clock.at = NOW + jp.STALE_MS + 1
        self.assertEqual(self.conn.tick()['sync'], 'stale')
        self.fake.on('GET', is_latest, 'latest_in.json')
        self.assertEqual(self.conn.refresh()['sync'], 'fresh')

    def test_a_late_read_never_overwrites_a_newer_write(self):
        self.connect()
        written = []

        def slow_read(request):
            # While this read is out, a clock-out goes through; then the old reply ("working") arrives.
            if not written:
                written.append(True)
                self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, status(200)) \
                    .on('GET', is_find, found())
                self.conn.submit('out')
            return {'status': 200, 'headers': {}, 'body': fixture('latest_in.json')}

        self.fake.routes.insert(0, ['GET', is_latest, slow_read, True])
        shown = self.conn.refresh()
        self.assertEqual((shown['sync'], shown['snapshot']['mode']), ('confirmed', 'off'))

    def test_remote_failure_never_touches_the_local_log(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        path = Path(folder.name) / 'timeclock.json'
        with patch.object(server, 'TIMECLOCK', path), patch.object(server, 'time_clock',
                                                                   side_effect=AssertionError('local used')):
            self.connect()
            self.fake.on('GET', is_latest, 'latest_in.json').on('POST', TRACK, jp.Offline())
            self.assertEqual(self.conn.submit('out')['sync'], 'offline')
        self.assertFalse(path.exists())
        self.assertFalse(hasattr(self.conn, 'local'))


class LocalAndShipped(unittest.TestCase):
    def test_local_provider_normalizes_the_log_and_finds_an_open_shift(self):
        est = timezone(timedelta(hours=-5))
        start = jp.utc_ms('2026-12-15T03:00:00Z')                 # 22:00 on the 14th, local
        log = {'revision': 3, 'events': [{'type': 'in', 'at': start}, {'type': 'break', 'at': start + 3 * 3600000},
                                         {'type': 'resume', 'at': start + 3 * 3600000 + 1800000}]}
        calls = []
        provider = jp.LocalProvider(lambda change: (calls.append(change), log)[1], tz=est, clock=lambda: NOW)
        state = provider.current()
        self.assertEqual((state['mode'], state['since'], state['local_revision'], state['source']),
                         ('working', start, 3, 'local'))
        self.assertIsNone(state['last']['remote_id'])
        self.assertEqual(state['last']['confirmation'], 'saved_on_this_mac')
        result = provider.entries('2026-12-15', '2026-12-16')
        self.assertEqual(result['open_before']['local_date'], '2026-12-14')
        self.assertEqual([e['type'] for e in result['events']], ['break', 'resume'])
        self.assertTrue(all(c == {} for c in calls))
        self.assertTrue(all(c['supported'] for c in provider.capabilities().values()))

    def test_local_submit_uses_the_revision_and_reports_a_refusal_as_conflict(self):
        def handle(change):
            if change.get('revision') != 0:
                raise ValueError('The time clock changed in another window. It has been refreshed.')
            return {'revision': 1, 'events': [change['add']]}
        provider = jp.LocalProvider(handle, tz=timezone.utc)
        done = provider.submit('in', clicked_at=NOW, expected_revision=0)
        self.assertEqual((done['confirmation'], done['local_revision'], done['recorded_at']),
                         ('saved_on_this_mac', 1, NOW))
        with self.assertRaises(jp.ProviderError) as e:
            provider.submit('in', clicked_at=NOW, expected_revision=5)
        self.assertEqual(e.exception.kind, 'conflict')

    def test_shipped_app_is_local_only_and_has_no_network_code(self):
        self.assertFalse(jp.JIBBLE_ENABLED)
        self.assertEqual(jp.local_status()['connection'], 'local_only')
        self.assertEqual(jp.local_status()['actions'], [])
        with self.assertRaises(jp.ProviderError) as e:
            jp.JibbleAdapter(None)
        self.assertEqual(e.exception.kind, 'disabled')
        with self.assertRaises(jp.ProviderError):
            jp.NoSecretStore().read('jibble.client_secret')
        source = (HERE / 'jibble_provider.py').read_text(encoding='utf-8')
        imports = re.findall(r'^\s*(?:import|from)\s+([\w.]+)', source, re.M)
        self.assertEqual(sorted(set(imports)), ['datetime', 'json', 're', 'urllib.parse', 'uuid'])
        self.assertNotIn('Connection(', (HERE / 'server.py').read_text(encoding='utf-8'))
        self.assertNotIn('JibbleAdapter(', (HERE / 'server.py').read_text(encoding='utf-8'))

    def test_fixtures_are_synthetic(self):
        for path in FIXTURES.iterdir():
            text = path.read_text(encoding='utf-8')
            self.assertNotIn('\r', text)
            self.assertNotRegex(text, r'eyJ[A-Za-z0-9_-]{10,}')          # no real-looking JWT
            for email in re.findall(r'[\w.+-]+@[\w-]+\.[\w.]+', text):
                self.assertTrue(email.endswith('.invalid'), email)

    def test_packaged_with_the_app(self):
        build = (HERE / 'build_app.py').read_text(encoding='utf-8')
        self.assertIn("'jibble_provider.py'", build)
        for name in ('provider.js', 'provider.css'):
            self.assertIn(name, server.ASSET_TYPES)
            self.assertTrue((HERE / 'assets' / name).is_file())

    def test_settings_card_and_page_test_match_the_shipped_status(self):
        page = (HERE / 'index.html').read_text(encoding='utf-8')
        card = page[page.index('id="jibbleSection"'):page.index('</section>', page.index('id="jibbleSection"'))]
        self.assertIn('>Local only<', card)
        self.assertIn(jp.LOCAL_ONLY_DETAIL, card)
        self.assertNotRegex(card, r'(?i)<(button|input|form)\b')
        mock = (HERE / 'test' / 'provider.test.html').read_text(encoding='utf-8')
        for text in (jp.LOCAL_ONLY_DETAIL, jp.UNAVAILABLE, jp.DOCS):
            self.assertIn(text, mock)
        script = (HERE / 'assets' / 'provider.js').read_text(encoding='utf-8')
        self.assertIn(jp.LOCAL_ONLY_DETAIL, script)
        self.assertNotRegex(script, r'localStorage|sessionStorage|indexedDB|document\.cookie')


class ProviderRoute(unittest.TestCase):
    """GET /timeclock/provider reads the status (never a change); POST refuses every action."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        context = patch.object(server, 'TIMECLOCK', Path(folder.name) / 'timeclock.json')
        context.start()
        self.addCleanup(context.stop)

    def handler(self, token):
        handler = object.__new__(server.Handler)
        handler.headers = {'X-Token': token}
        handler.path = '/timeclock/provider'
        response = []
        handler.reply = lambda code, reply: response.append((code, reply))
        return handler, response

    def get(self, token=server.TOKEN):
        handler, response = self.handler(token)
        handler.do_GET()
        return response[0]

    def post(self, body, token=server.TOKEN):
        data = json.dumps(body).encode()
        handler, response = self.handler(token)
        handler.headers['Content-Length'] = str(len(data))
        handler.rfile = io.BytesIO(data)
        handler.do_POST()
        return response[0]

    def test_status_is_a_read_and_local_only(self):
        code, reply = self.get()
        self.assertEqual(code, 200)
        self.assertEqual((reply['connection'], reply['label'], reply['jibble']['available'], reply['writes']),
                         ('local_only', 'Local only', False, False))
        self.assertEqual(reply, jp.local_status())
        self.assertFalse(server.TIMECLOCK.exists())
        self.assertEqual(self.get(token='wrong')[0], 403)

    def test_every_action_is_refused(self):
        for action in ('status', 'setup', 'verify', 'refresh', 'disconnect', 'submit', None):
            code, reply = self.post({'action': action})
            self.assertEqual(code, 400)
            self.assertIn('isn’t available', reply['error'])
        self.assertEqual(self.post({}, token='wrong')[0], 403)
        self.assertFalse(server.TIMECLOCK.exists())

    def test_the_page_reads_it_with_a_get(self):
        script = (HERE / 'assets' / 'provider.js').read_text(encoding='utf-8')
        self.assertIn("call('/timeclock/provider')", script)
        self.assertNotRegex(script, r"call\('/timeclock/provider',")


if __name__ == '__main__':
    unittest.main()
