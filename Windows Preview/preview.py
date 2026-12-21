"""Look-only preview of Media Tools for Windows (or any computer).

Serves the real interface from ../Media Downloader (index.html and assets)
with pretend data and simulated progress. Nothing is downloaded, transcribed
or updated, and no settings are saved. The real app only runs on a Mac.
"""
import json
import sys
import threading
import time
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

APP = Path(__file__).resolve().parent.parent / 'Media Downloader'
# The real caption grouping (standard library only), run on the test fixtures for the preview.
sys.path.insert(0, str(APP.parent / 'Lyric Tools'))
import caption_groups  # noqa: E402
sys.path.insert(0, str(APP))
import work_sources  # noqa: E402
import timeclock  # noqa: E402
import caption_tracks  # noqa: E402
import transcript_export  # noqa: E402
FIXTURES = APP / 'fixtures'
RUNS = set()   # recordings that have had a pretend caption run
TYPES = {'.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
         '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf'}
DOWNLOADS = '/Users/media/Downloads'
LIBRARY = '/Users/media/Downloads/Media Tools Outputs'


def media(title, video_id, ext):
    """Where the app saves a download: one folder per recording, the file in its Media folder."""
    folder = f'{LIBRARY}/{title} [{video_id}]'
    return folder, f'{folder}/Media/{title}{ext}'


def entry(title, video_id, ext, date, request, **extra):
    folder, file = media(title, video_id, ext)
    return dict({'file': file, 'folder': folder, 'video_id': video_id, 'title': title, 'date': date,
                 'request': request}, **extra)


HISTORY = [
    entry('Way Maker (Live)', 'preview1', '.mp3', '2026-12-06 10:42',
          {'url': 'https://www.youtube.com/watch?v=preview1', 'site': 'Youtube', 'start': 0, 'end': 318,
           'duration': 318, 'kind': 'mp3', 'quality': '320', 'subtitle': 'YouTube auto-captions|en'},
          captions={'language': 'en', 'source': 'auto', 'precision': 'word'}),
    entry('Sunday Service Highlights', 'preview2', '.mp4', '2026-12-05 19:15',
          {'url': 'https://www.youtube.com/watch?v=preview2', 'site': 'Youtube', 'start': 1800, 'end': 1890,
           'duration': 3600, 'kind': 'mp4', 'quality': '1080'},
          section={'start': 1800, 'end': 1890, 'exact': False}),
    entry('Youth Night Recap', 'preview3', '.mp4', '2026-12-01 21:03',
          {'url': 'https://www.instagram.com/reel/preview3', 'site': 'Instagram', 'start': 0, 'end': 47,
           'duration': 47, 'kind': 'mp4', 'quality': 'best'}),
]
# A few more pretend songs, so Recent has more than one page to turn through.
for n, song in enumerate(['Goodness of God', 'Build My Life', 'Graves Into Gardens', 'King of Kings',
                          'Holy Forever', 'Firm Foundation', 'Gratitude'], start=4):
    HISTORY.append({'file': media(song, f'preview{n}', '.mp3')[1], 'title': song, 'date': f'2026-11-{30 - n:02d} 11:00',
                    **({'captions': {'language': 'en', 'source': 'uploaded', 'precision': 'cue'}} if n == 4 else {}),
                    'request': {'url': f'https://www.youtube.com/watch?v=preview{n}', 'site': 'Youtube',
                                'start': 0, 'end': 300, 'duration': 300, 'kind': 'mp3', 'quality': '320'}})
VIDEO = {'site': 'Youtube', 'thumbnail': None, 'id': 'preview', 'title': 'Goodness of God (Live) | Victory Faith Worship',
         'duration': 365, 'heights': [2160, 1080, 720, 480, 360],
         'subtitles': [{'value': 'Uploaded|en', 'label': 'English — Uploaded'},
                       {'value': 'YouTube auto-captions|en', 'label': 'English — YouTube auto-captions'}]}
PREFERENCES = {'destination': DOWNLOADS, 'kind': 'mp4', 'cookies': '', 'level': False, 'accent': 'blue', 'warmth': 50,
               'caption_words': 4}
JOBS = {}
# Home's planner: made-up tasks only, dated around today. GET /preview-planner?n=0|1|3|12|120&done=1 swaps in
# another made-up set (done=1 marks them all complete), to see the empty, finished and busy screens.
SAMPLE_TASKS = ['Export the Sunday highlight reel', 'Send lyrics to the projection team', 'Colour pass on the youth recap',
                'Approve the thumbnail for the Christmas service announcement and send it to the team for the newsletter',
                'Cut three shorts from the sermon', 'Archive last month\'s raw footage', 'Check the stream audio levels',
                'Update the lower thirds', 'Book the camera for the baptism service', 'Back up the drive']
SAMPLE_PROJECTS = ['Sunday service', '', 'Youth', 'Christmas', 'Sunday service', '', 'Live stream', '', 'Baptisms', '']
SAMPLE_DUE = [-3, -1, 0, 0, 1, 2, 4, 9, None, None]


def preview_planner(n=12, done=False):
    import datetime
    today = datetime.date.today()
    tasks = []
    for i in range(n):
        offset = SAMPLE_DUE[i % len(SAMPLE_DUE)]
        title = SAMPLE_TASKS[i % len(SAMPLE_TASKS)] + (f' ({i // len(SAMPLE_TASKS) + 1})' if i >= len(SAMPLE_TASKS) else '')
        tasks.append({'id': f'preview{i:04d}', 'title': title, 'project': SAMPLE_PROJECTS[i % len(SAMPLE_PROJECTS)],
                      'done': done or i % 11 == 10,
                      'due': '' if offset is None else (today + datetime.timedelta(days=offset + i // 10)).isoformat()})
    sunday = today + datetime.timedelta(days=(6 - today.weekday()) % 7 or 7)
    return {'revision': 0, 'displayName': 'Preview', 'tasks': tasks,
            'services': [{'title': 'Sunday morning', 'when': f'{sunday.isoformat()}T09:30', 'checks': [True, True, False, False, False]}]}


PLANNER = preview_planner()


def preview_timeclock(state='off'):
    """Home's time clock with made-up times around now: off (a finished shift today), working (an earlier shift,
    then the current one with a short break) or break (on a break now). Kept in memory only."""
    now = int(time.time() * 1000)
    m = 60000
    earlier = [('in', now - 330 * m), ('break', now - 270 * m), ('resume', now - 255 * m), ('out', now - 200 * m)]
    events = {'off': earlier,
              'working': earlier + [('in', now - 94 * m - 8000), ('break', now - 60 * m), ('resume', now - 50 * m)],
              'break': earlier + [('in', now - 120 * m), ('break', now - 5 * m - 12000)]}.get(state, [])
    return {'revision': 0, 'events': [{'type': t, 'at': at} for t, at in events]}


TIMECLOCK = timeclock.fresh()
REMINDERS = timeclock.no_reminders()   # Settings › Time clock reminders, in memory only


def preview_chaser_rows():
    """Made-up Chaser assignments (example.invalid links only), as Chaser.swift hands them to the page."""
    import datetime
    today = datetime.date.today()
    names = [(-5, 'Confirm baptism slides'), (0, 'Send the livestream rundown'), (0, 'Approve youth night graphic'),
             (3, 'Record the announcement video'), (3, 'Check the offering slide'), (3, 'Upload the podcast'),
             (3, 'Proof the bulletin'), (12, 'Plan the Easter series bumper')]
    # Home and My tasks only show tasks a source confirms are assigned to you, so these look like Chaser's.
    return [{'key': f'chaser:preview-{i}', 'title': t, 'assigned': True,
             'due': (today + datetime.timedelta(days=d)).isoformat(), 'source': 'Chaser', 'channel': 'media-team',
             'acknowledged': i != 3, 'link': f'https://example.invalid/archives/preview-{i}'}
            for i, (d, t) in enumerate(names)]


# The Mac app's Chaser bridge (Chaser.swift), pretended in the page: the real server never returns tasks, so the
# rows come the way they do on the Mac. ?chaser=off starts not connected (a first run), ?chaser=rejected with a
# key Chaser refuses. Connect connects at once (the Mac asks for a key); updates are answered as saved.
CHASER_BRIDGE = '''<script>(() => {
  const sample = __ROWS__, start = '__START__';
  let connected = start !== 'off', valid = start === 'on', rows = start === 'on' ? sample : [];
  const said = () => !connected ? '' : valid ? `Chaser \\u00b7 ${rows.length} open`
    : 'Chaser didn\\u2019t recognize the API key (invalid_api_key). Check that it\\u2019s active in Chaser \\u2192 Connect.';
  const answer = (body, extra = {}) => setTimeout(() => window.vfChaserResult?.({connected, valid, rows: valid ? rows : [],
    message: said(), action: body.action || '', key: body.key || '', ...extra}), 250);
  window.webkit = {messageHandlers: {chaser: {postMessage(body) {
    if (body.action === 'connect') { connected = valid = true; rows = sample.map(r => ({...r})); }
    if (body.action === 'disconnect') { connected = valid = false; rows = []; }
    const row = valid && rows.find(r => r.key === body.key);
    if (row && body.action === 'acknowledge') row.acknowledged = true;
    if (row && body.action === 'complete') rows = rows.filter(r => r !== row);
    if (row && body.action === 'reschedule') row.due = body.due;
    answer(body, row ? {update: 'saved'} : {});
  }}}};
})();</script>'''


def chaser_bridge(start):
    start = start if start in ('on', 'off', 'rejected') else 'on'
    return CHASER_BRIDGE.replace('__ROWS__', json.dumps(preview_chaser_rows()).replace('<', '\\u003c')).replace('__START__', start)
LOCK = threading.Lock()
lyrics_ready = False
ENGINE = {'version': '2026.10.26', 'source': 'bundled', 'bundled': '2026.10.26', 'checked': time.time() - 3 * 86400,
          'latest': '2026.12.6', 'error': '', 'previous': None}
COPIED = ['https://www.youtube.com/watch?v=copied1']


def plan(stages, result=None, file=None, log='', items=None, summary=None):
    """A pretend job: (stage, seconds, show percentage) steps, then done."""
    key = uuid.uuid4().hex
    with LOCK:
        JOBS[key] = {'stages': stages, 'started': time.time(), 'result': result, 'file': file, 'log': log,
                     'items': items, 'summary': summary}
    return {'job': key}


def pretend_items(job, elapsed, total):
    """Several links: earlier ones finish (the second one fails, to show how that looks)."""
    urls = job['items']
    current = len(urls) if elapsed >= total else int(elapsed / total * len(urls))
    items = []
    for i, url in enumerate(urls):
        item = {'url': url, 'title': f'Pretend video {i + 1}' if i <= current else None}
        if i < current:
            if i == 1:
                item.update(state='failed', error='This video is private. Only people the uploader shared it with can open it. '
                                                  'Turn on Sign in with your browser in Settings, then try again.')
            else:
                item.update(state='done', file=media(f'Pretend video {i + 1}', f'batch{i}', '.mp4')[1], warnings=[])
        else:
            item['state'] = 'running' if i == current else 'waiting'
        items.append(item)
    return items


def job_state(key):
    with LOCK:
        job = JOBS.get(key)
    if not job:
        return {}
    elapsed = time.time() - job['started']
    total = sum(s for _, s, _ in job['stages'])
    state = {'started': job['started'], 'log': job['log']}
    if job.get('items'):
        state['items'] = pretend_items(job, elapsed, total)
    if job.get('cancelled'):
        return dict(state, state='cancelled', message='Cancelled. Nothing was changed (preview).')
    if elapsed >= total:
        state.update(state='done', message=job.get('summary') or 'Ready (preview — nothing was saved)', percent=100,
                     result=job['result'])
        if job['file']:
            state['file'] = job['file']
        return state
    t = 0
    for stage, seconds, measured in job['stages']:
        if elapsed < t + seconds:
            # Like the app: one figure for the whole job, never blank.
            state.update(state='running', stage=stage, percent=round(elapsed / total * 100, 1))
            if stage == 'Downloading':
                # Like the app: which track, how much and how fast, beside the stage.
                part = (elapsed - t) / seconds
                track = 'Video track' if part < .75 else 'Audio track'
                whole = 84.2 if part < .75 else 6.1
                share = part / .75 if part < .75 else (part - .75) / .25
                state['detail'] = f'{track} · {whole * share:.1f} of {whole} MB · 6.4 MB/s'
            elif stage == 'Processing':
                state['detail'] = 'Joining the video and audio'
            return state
        t += seconds


def frame(seconds):
    hue = int(seconds * 7) % 360
    stamp = f'{int(seconds // 60)}:{int(seconds % 60):02d}'
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">'
           f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl({hue},45%,30%)"/>'
           f'<stop offset="1" stop-color="hsl({(hue + 60) % 360},45%,12%)"/></linearGradient></defs>'
           f'<rect width="640" height="360" fill="url(#g)"/>'
           f'<text x="320" y="170" fill="#fff" font-family="sans-serif" font-size="30" text-anchor="middle">Preview frame</text>'
           f'<text x="320" y="215" fill="#fffb" font-family="sans-serif" font-size="22" text-anchor="middle">{stamp}</text></svg>')
    from urllib.parse import quote
    return 'data:image/svg+xml;charset=utf-8,' + quote(svg)


BADGE = ('<div style="position:fixed;right:12px;bottom:10px;z-index:99;padding:5px 10px;border-radius:8px;'
         'background:#000b;color:#fff;font:12px sans-serif;pointer-events:none">'
         'Windows preview · pretend data · nothing is downloaded</div>')


MEDIA_SUFFIXES = ('.mp4', '.mov', '.mkv', '.mp3', '.m4a', '.wav', '.aac', '.flac', '.ogg', '.opus', '.webm')


def source_info(value):
    """Pretend version of the app's check of a chosen recording."""
    text = str(value or '').strip()
    if not text:
        raise ValueError('Choose a recording first.')
    if text.startswith('/Volumes/Offline'):
        raise ValueError('The drive “Offline” isn’t connected. Connect it, then try again.')
    name = text.replace('\\', '/').rsplit('/', 1)[-1]
    if not name.lower().endswith(MEDIA_SUFFIXES):
        raise ValueError(f'“{name}” isn’t a recording Media Tools can caption. Choose a video or audio file.')
    record = next((r for r in HISTORY if r['file'] == text), None)
    if record is HISTORY[-1]:
        raise ValueError(f'“{name}” isn’t there any more. It may have been moved or deleted.')
    request = (record or {}).get('request') or {}
    title = (record or {}).get('title') or name.rsplit('.', 1)[0]
    captions = (record or {}).get('captions')
    saved = {'kind': 'youtube-' + captions['source'], 'language': captions['language'], 'basis': 'source'} if captions else None
    return {'file': text, 'name': name, 'title': title,
            'kind': 'audio' if name.lower().endswith(('.mp3', '.m4a', '.wav', '.aac', '.flac', '.ogg', '.opus')) else 'video',
            'url': request.get('url'), 'site': request.get('site'), 'youtube': 'youtube.com' in str(request.get('url')),
            'section': (record or {}).get('section'), 'saved': saved,
            'folder': (record or {}).get('folder') or f'{LIBRARY}/{title}'}


def pretend_preview(req):
    """Like the app: the newest run's timings, else the saved subtitles, grouped by the real code."""
    info = source_info(req.get('file'))
    words = caption_groups.checked_words(req.get('words', 4))
    lead = float(req.get('lead') or 0)
    runs = sorted(n for f, n in RUNS if f == info['folder'])
    saved = info['saved']
    if runs or (saved and saved['kind'] == 'youtube-auto'):
        data = json.loads((FIXTURES / 'sermon-words.json').read_text(encoding='utf-8'))
        cues = [{'start': s['start'], 'end': s['end'], 'text': s['text'].strip(),
                 'words': [dict(w, word=w['word'].strip()) for w in s['words']]} for s in data['segments']]
        precision, source = 'word', (f'Run {runs[-1]:03} (Whisper)' if runs else 'the subtitles saved with this download')
        share = f'{info["folder"]}/Captions/Run {runs[-1]:03}/01 - PREMIERE CAPTIONS - {info["title"]}.json' if runs else None
    elif saved:
        cues, precision = caption_tracks.read_track(FIXTURES / 'sentence-subtitles.en.srt')
        source, share = 'the subtitles saved with this download', None
    else:
        return {'available': False, 'words': words}
    planned = caption_groups.plan(cues, precision, words, lead, 20)
    return {'available': True, 'words': words, 'from': source, 'run': share, 'precision': precision,
            'split': planned['split'], 'over_limit': planned['over_limit'], 'count': len(planned['captions']),
            'captions': [{'start': round(c['start'], 2), 'end': round(c['end'], 2), 'text': c['text']}
                         for c in planned['captions'][:6]]}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, status, body, kind):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def reply(self, data, status=200):
        self.send(status, json.dumps(data).encode(), 'application/json')

    def do_GET(self):
        p = urlparse(self.path)
        if p.path == '/':
            initial = {'preferences': PREFERENCES, 'history': HISTORY,
                       'build': {'version': '1.8.1', 'commit': '15565de', 'built': '2026-12-07T18:00:00Z', 'bundled': True}}
            page = (APP / 'index.html').read_text(encoding='utf-8')
            page = page.replace('__BOOTSTRAP__', json.dumps(initial).replace('<', '\\u003c'))
            page = page.replace('__ACCENT_HUE__', str(PREFERENCES.get('accent_hue', 165)))
            page = page.replace('__GREY_HUE__', str(PREFERENCES.get('grey_hue', 250)))
            page = page.replace('__LIGHTNESS__', str(PREFERENCES.get('lightness', 0)))
            page = page.replace('</body>', BADGE + '</body>')
            page = page.replace('<head>', '<head>' + chaser_bridge(parse_qs(p.query).get('chaser', ['on'])[0]), 1)
            return self.send(200, page.encode(), 'text/html; charset=utf-8')
        if p.path.startswith('/assets/'):
            path = (APP / 'assets' / p.path[8:]).resolve()
            if path.parent == (APP / 'assets').resolve() and path.suffix in TYPES and path.is_file():
                return self.send(200, path.read_bytes(), TYPES[path.suffix])
            return self.reply({'error': 'Not found'}, 404)
        if p.path == '/preferences':
            return self.reply(PREFERENCES)
        if p.path == '/history':
            # The oldest pretend file shows how History looks when a file was moved away.
            return self.reply([dict(r, missing=(i == len(HISTORY) - 1)) for i, r in enumerate(HISTORY)])
        if p.path == '/active':
            return self.reply({})
        if p.path == '/engine':
            return self.reply(ENGINE)
        if p.path == '/clipboard':
            return self.reply({'links': COPIED})
        if p.path == '/lyrics/status':
            # The last pretend file was moved away, so it isn't offered (like the app).
            recent = [{'file': r['file'], 'title': r['title'], 'name': Path(r['file']).name} for r in HISTORY[:-1]]
            if lyrics_ready:
                return self.reply({'state': 'ready', 'message': 'Ready.', 'recent': recent, 'latest': recent[0]})
            return self.reply({'state': 'needs-setup', 'recent': recent, 'latest': recent[0],
                               'message': 'Transcribing on this Mac needs a one-time setup (about 3.5 GB download).'})
        if p.path == '/preview-planner':
            global PLANNER
            q = parse_qs(p.query)
            PLANNER = preview_planner(int(q.get('n', ['12'])[0]), q.get('done') == ['1'])
            return self.reply({'ok': True, 'tasks': len(PLANNER['tasks'])})
        if p.path == '/preview-timeclock':
            global TIMECLOCK
            TIMECLOCK = preview_timeclock(parse_qs(p.query).get('state', ['off'])[0])
            return self.reply({'ok': True})
        if p.path == '/job':
            return self.reply(job_state(parse_qs(p.query).get('id', [''])[0]))
        self.reply({'error': 'Not found'}, 404)

    def do_POST(self):
        global lyrics_ready
        size = int(self.headers.get('Content-Length') or 0)
        req = json.loads(self.rfile.read(size) or b'{}')
        path = self.path
        if path == '/preferences':
            if 'caption_words' in req:
                try:
                    req['caption_words'] = caption_groups.checked_words(req['caption_words'])
                except ValueError as error:
                    return self.reply({'error': str(error)}, 400)
            PREFERENCES.update({k: v for k, v in req.items() if k in ('kind', 'destination', 'cookies', 'level', 'accent', 'warmth',
                                                                       'caption_words', 'lightness', 'accent_hue', 'grey_hue',
                                                                       'visual', 'custom_palette')})
            return self.reply(PREFERENCES)
        if path == '/dashboard':
            # Like the real server: no tasks from here (Home and My tasks come from the Chaser bridge above).
            reply = lambda state: {**state, 'remote': work_sources.remote_items(), 'sources': work_sources.status()}
            if not req:
                return self.reply(reply(PLANNER))
            if req.get('revision') != PLANNER['revision']:
                return self.reply({'error': 'The planner changed in another window. Reload before editing.'}, 400)
            try:
                tasks = []
                for i, t in enumerate(req.get('tasks', [])):
                    tasks.append({'id': t.get('id') or uuid.uuid4().hex[:12], 'title': str(t['title'])[:100],
                                  'project': str(t.get('project', ''))[:60], 'done': bool(t.get('done')),
                                  'due': work_sources.valid_day(t.get('due', ''))})
            except (ValueError, KeyError) as e:
                return self.reply({'error': str(e)}, 400)
            PLANNER.update(displayName=req.get('displayName', ''), tasks=tasks, services=req.get('services', []),
                           stars=[str(k) for k in req.get('stars', PLANNER.get('stars', []))][:1000],
                           chaserLink=str(req.get('chaserLink', PLANNER.get('chaserLink', '')))[:300],
                           revision=PLANNER['revision'] + 1)
            return self.reply(reply(PLANNER))
        if path == '/timeclock':
            global TIMECLOCK, REMINDERS
            try:
                if 'reminders' in req:
                    doc = timeclock.valid_reminders(req['reminders']) if set(req) == {'reminders'} else None
                    if doc is None:
                        raise ValueError('Invalid reminder settings.')
                    REMINDERS = doc
                elif req:
                    TIMECLOCK = timeclock.apply(TIMECLOCK, req)
            except ValueError as error:
                return self.reply({'error': str(error)}, 400)
            return self.reply(dict(TIMECLOCK, reminders=REMINDERS))
        if path == '/dashboard/destination':
            return self.reply({'ok': True})
        if path == '/download-batch':
            urls = [str(u) for u in req.get('urls', [])][:20]
            saved = len(urls) - (1 if len(urls) > 1 else 0)
            return self.reply(plan([('Downloading', 4 * len(urls), True)], result={'items': []},
                                   items=urls, summary=f'Saved {saved} of {len(urls)}. (preview — nothing was saved)'))
        if path == '/engine/update':
            def finish():
                time.sleep(5)
                ENGINE.update(version='2026.12.6', source='updated', checked=time.time(), previous=None)
            threading.Thread(target=finish, daemon=True).start()
            return self.reply(plan([('Checking for a newer download engine', 1, False),
                                    ('Downloading the download engine', 3, True),
                                    ('Checking the new download engine', 1, False)], summary='Download engine updated to 2026.12.6.'))
        if path == '/engine/rollback':
            ENGINE.update(version='2026.10.26', source='bundled', previous=None)
            return self.reply(ENGINE)
        if path == '/frame':
            return self.reply({'image': frame(float(req.get('time', 0))), 'time': req.get('time', 0)})
        if path == '/inspect':
            return self.reply(plan([('Reading video information', 2.6, False)], result=dict(VIDEO, url=req.get('url', ''))))
        if path == '/engine/check':
            return self.reply(dict(ENGINE, available=ENGINE['source'] == 'bundled'))
        if path == '/download':
            ext = {'mov': '.mov', 'mkv': '.mkv', 'mp3': '.mp3', 'm4a': '.m4a', 'wav': '.wav', 'original': '.m4a'}.get(req.get('kind'), '.mp4')
            item = entry(VIDEO['title'], VIDEO['id'], ext, time.strftime('%Y-%m-%d %H:%M'), req)
            target = item['file']
            HISTORY.insert(0, item)
            return self.reply(plan([('Preparing download', 1, False), ('Downloading', 12, True), ('Processing', 2, False)],
                                   result={'file': target, 'warnings': [], 'folder': item['folder']}, file=target,
                                   log='[preview] No real download happens in the Windows preview.\n'))
        if path == '/lyrics/setup':
            lyrics_ready = True
            return self.reply(plan([('Creating Python environment', 1.5, False),
                                    ('Installing caption packages', 3, False),
                                    ('Downloading the speech model (about 3 GB)', 4, True)], result={'setup': True}))
        if path == '/lyrics/source':
            try:
                return self.reply(source_info(req.get('file')))
            except ValueError as error:
                return self.reply({'error': str(error)}, 400)
        if path == '/lyrics/tracks':
            info = source_info(req.get('file'))
            if not info['youtube']:
                return self.reply({'error': 'This recording didn’t come from YouTube.'}, 400)
            time.sleep(1.2)   # like asking YouTube
            return self.reply({'tracks': [
                {'value': 'Uploaded|en', 'label': 'English — Uploaded', 'language': 'en', 'name': 'English', 'source': 'uploaded'},
                {'value': 'YouTube auto-captions|en', 'label': 'English — YouTube auto-captions', 'language': 'en',
                 'name': 'English', 'source': 'auto'}]})
        if path == '/lyrics/preview':
            try:
                return self.reply(pretend_preview(req))
            except ValueError as error:
                return self.reply({'error': str(error)}, 400)
        if path == '/lyrics/rebuild':
            share = str(req.get('file') or '')
            run = share.rsplit('/', 1)[0]
            folder = run.rsplit('/Captions/', 1)[0]
            number = len([r for r in RUNS if r[0] == folder]) + 1
            RUNS.add((folder, number))
            new = f'{folder}/Captions/Run {number:03}'
            title = transcript_export.title_from(share.rsplit('/', 1)[-1])
            files = {k: f'{new}/{n}' for k, n in transcript_export.file_names(title).items()}
            return self.reply(plan([('Making captions from the saved timings', 1.5, False)],
                                   result={'folder': new, 'recording_folder': folder, 'files': files, 'srt': files['srt'],
                                           'screens': 31, 'precision': 'word', 'words': req.get('words'), 'over_limit': 0},
                                   file=files['premiere']))
        if path in ('/lyrics', '/lyrics/captions'):
            whisper = path == '/lyrics'
            info = source_info(req.get('source'))
            number = len([r for r in RUNS if r[0] == info['folder']]) + 1
            RUNS.add((info['folder'], number))
            run = f'{info["folder"]}/Captions/Run {number:03}'
            files = {k: f'{run}/{n}' for k, n in transcript_export.file_names(info['title']).items()}
            stages = ([('Reading recording', 1, False), ('Transcribing', 10, True), ('Grouping captions', 1, False)]
                      if whisper else [('Getting YouTube subtitles', 2, False), ('Writing the transcript', 1, False)])
            return self.reply(plan(stages, result={'folder': run, 'recording_folder': info['folder'], 'files': files,
                                                   'srt': files['srt'], 'screens': 42, 'words': req.get('words'),
                                                   'over_limit': 0,
                                                   'precision': 'word' if whisper or 'auto' in str(req.get('track')) else 'cue'},
                                   file=files['premiere'],
                                   log='Preparing locally. No assistant or cloud API is used.\n[preview] Pretend transcript.\n'))
        if path == '/update/check':
            return self.reply({'current': '1.8.1', 'available': True, 'can_update': True, 'reason': '', 'last_error': '',
                               'latest': {'sha': 'f' * 40, 'short': 'fffffff', 'version': '1.9.0', 'label': '1.9.0', 'date': '2026-12-08T09:30:00Z',
                                          'message': 'Preview: a pretend newer version'}})
        if path == '/update':
            return self.reply(plan([('Checking GitHub', 1, False), ('Downloading update', 3, True), ('Unpacking', 1, False),
                                    ('Building the new app', 6, False), ('Checking the new app', 1, False)],
                                   result={'ready': True, 'sha': 'fffffff', 'message': 'Preview'}))
        if path == '/cancel':
            with LOCK:
                if req.get('job') in JOBS:
                    JOBS[req['job']]['cancelled'] = True
            return self.reply({'ok': True})
        if path in ('/folder', '/open-folder', '/update/restart'):
            return self.reply({'ok': True})
        self.reply({'error': 'Unknown request'}, 400)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    url = f'http://127.0.0.1:{server.server_port}/?token=preview'
    print('Media Tools preview (look only, pretend data):', url)
    print('Keep this window open while you look around. Close it to stop.', flush=True)
    if '--no-browser' not in sys.argv:
        webbrowser.open(url)
    server.serve_forever()
