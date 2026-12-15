"""Calendar's private "For review" mentions: dates read from made-up messages, dismissals kept on this Mac only."""
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server

# A made-up Friday evening message, sent in New York (UTC-5).
FRIDAY = '2026-12-11T18:30:00-05:00'


def message(mid, text, sent=FRIDAY, **extra):
    return dict({'id': mid, 'text': text, 'sent': sent, 'link': f'https://example.slack.com/archives/C1/p{mid}',
                 'channel': '#media'}, **extra)


class MentionDayTests(unittest.TestCase):
    def test_relative_words_count_from_the_message_day(self):
        self.assertEqual(server.mention_day('Can you have it ready today?', FRIDAY), '2026-12-11')
        self.assertEqual(server.mention_day('tonight works', FRIDAY), '2026-12-11')
        self.assertEqual(server.mention_day('the stream test is tomorrow', FRIDAY), '2026-12-12')
        self.assertEqual(server.mention_day('slides by Monday please', FRIDAY), '2026-12-14')
        self.assertEqual(server.mention_day('next Friday is fine', FRIDAY), '2026-12-18')
        self.assertEqual(server.mention_day('due Friday', FRIDAY), '2026-12-18', 'a weekday is the next one, never today')

    def test_the_senders_day_not_utc(self):
        # 23:30 in New York is already the next day in UTC: "tomorrow" is still counted from the New York day.
        late = '2026-12-11T23:30:00-05:00'
        self.assertEqual(server.mention_day('tomorrow', late), '2026-12-12')
        self.assertEqual(server.mention_day('tomorrow', '2026-12-12T04:30:00+00:00', 'America/New_York')
                         in ('2026-12-12', '2026-12-13'), True)

    def test_explicit_dates(self):
        self.assertEqual(server.mention_day('due 2026-12-18 at noon', FRIDAY), '2026-12-18')
        self.assertEqual(server.mention_day('the 12/24 service', FRIDAY), '2026-12-24')
        self.assertEqual(server.mention_day('by 1/3/27', FRIDAY), '2027-01-03')
        self.assertEqual(server.mention_day('Dec 20th rehearsal', FRIDAY), '2026-12-20')
        self.assertEqual(server.mention_day('on 5 January', FRIDAY), '2027-01-05', 'past dates without a year are next year')
        self.assertEqual(server.mention_day('February 29', FRIDAY), '', 'no Feb 29 in 2027: no invented date')

    def test_no_date_no_item(self):
        for text in ['Thanks for the edit!', 'at 3pm', 'version 2.5 is out', 'room 12/', 'Sunday was great', 'on Sunday’s stream']:
            self.assertEqual(server.mention_day(text, FRIDAY), '', text)
        self.assertEqual(server.mention_day('tomorrow', 'not a time'), '')

    def test_ordinary_words_and_fractions_are_not_dates(self):
        for text in ['Need 2 decisions', 'maybe 5 people', 'the marketing 3 plan', '2 junior volunteers',
                     '1/2 the slides', 'cover 3/4 of the set', 'thanks for today', 'photos from tonight']:
            self.assertEqual(server.mention_day(text, FRIDAY), '', text)
        self.assertEqual(server.mention_day('2 December', FRIDAY), '2026-12-02')
        self.assertEqual(server.mention_day('Sept 3', FRIDAY), '2027-09-03')

    def test_this_weekday_on_that_weekday_is_the_same_day(self):
        self.assertEqual(server.mention_day('this Friday', FRIDAY), '2026-12-11')
        self.assertEqual(server.mention_day('by Friday', FRIDAY), '2026-12-18')

    def test_first_named_date_wins(self):
        self.assertEqual(server.mention_day('Moved from Dec 20 to tomorrow', FRIDAY), '2026-12-20')


class ReviewStoreTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / 'calendar-review.json'
        for key, value in [('CALENDAR_REVIEW', self.file), ('MENTION_SOURCE', None)]:
            context = patch.object(server, key, value)
            context.start()
            self.addCleanup(context.stop)

    def post(self, change):
        body = json.dumps(change).encode()
        handler = object.__new__(server.Handler)
        handler.headers = {'Content-Length': str(len(body)), 'X-Token': server.TOKEN}
        handler.path = '/calendar/review'
        handler.rfile = io.BytesIO(body)
        response = []
        handler.reply = lambda code, data: response.append((code, data))
        handler.do_POST()
        return response[0]

    def test_no_message_access_is_a_coverage_gap_not_an_error(self):
        status, data = self.post({})
        self.assertEqual(status, 200)
        self.assertEqual(data, {'connected': False, 'source': 'Slack', 'items': []})
        self.assertFalse(self.file.exists(), 'reading never writes')

    def test_one_dated_one_undated_dismiss_and_reload(self):
        inbox = [message('1', 'Can you cut the promo by tomorrow?'), message('2', 'Great job on Sunday’s stream!')]
        with patch.object(server, 'MENTION_SOURCE', lambda: inbox), patch('urllib.request.urlopen') as net, \
                patch('subprocess.run') as run:
            status, data = self.post({})
            self.assertEqual(status, 200)
            self.assertTrue(data['connected'])
            self.assertEqual([(m['id'], m['day']) for m in data['items']], [('1', '2026-12-12')], 'one review item')
            self.assertTrue(data['items'][0]['link'].startswith('https://example.slack.com/'))
            status, data = self.post({'dismiss': {'id': '1', 'revision': data['items'][0]['revision']}})
            self.assertEqual((status, data['items']), (200, []))
            # A fresh read (the app reopened): still dismissed.
            self.assertEqual(self.post({})[1]['items'], [])
            net.assert_not_called()
            run.assert_not_called()
        stored = json.loads(self.file.read_text(encoding='utf-8'))
        self.assertEqual(list(stored), ['dismissed'])
        self.assertNotIn('promo', self.file.read_text(encoding='utf-8'), 'the message text is never stored')

    def test_an_edit_updates_in_place_and_never_resurfaces_once_dismissed(self):
        inbox = [message('7', 'Lower thirds by Dec 18'), message('7', 'Lower thirds by Dec 19', edited='2026-12-12T09:00:00-05:00')]
        with patch.object(server, 'MENTION_SOURCE', lambda: inbox):
            items = self.post({})[1]['items']
            self.assertEqual([(m['id'], m['day'], m['text']) for m in items], [('7', '2026-12-19', 'Lower thirds by Dec 19')])
            self.post({'dismiss': {'id': '7', 'revision': items[0]['revision']}})
            inbox.append(message('7', 'Lower thirds by Dec 21', edited='2026-12-13T09:00:00-05:00'))
            self.assertEqual(self.post({})[1]['items'], [])

    def test_bad_requests_and_damaged_store(self):
        self.assertEqual(self.post({'dismiss': {'id': ''}})[0], 400)
        self.assertEqual(self.post({'dismiss': 'x'})[0], 400)
        self.file.write_text('{not json', encoding='utf-8')
        status, data = self.post({})
        self.assertEqual((status, data['items']), (200, []))
        self.assertTrue(list(self.file.parent.glob('calendar-review.damaged-*.json')), 'kept aside, not lost')

    def test_links_are_slack_only_and_text_is_short(self):
        inbox = [message('9', 'tomorrow ' + 'x' * 300, link='https://evil.example/archives/1')]
        with patch.object(server, 'MENTION_SOURCE', lambda: inbox):
            item = self.post({})[1]['items'][0]
        self.assertEqual(item['link'], '')
        self.assertLessEqual(len(item['text']), 141)


if __name__ == '__main__':
    unittest.main()
