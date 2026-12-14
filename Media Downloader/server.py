#!/usr/bin/env python3
"""Local single-user media downloader. No remote UI access or shell interpolation."""
import json, os, re, secrets, signal, subprocess, sys, threading, time, uuid, webbrowser, shutil, base64, math, platform, unicodedata
from pathlib import Path
import lyrics, updater, progress, engine, work_sources
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
ROOT=Path(__file__).resolve().parent
TOKEN=secrets.token_urlsafe(32)
JOBS={}; LOCK=threading.RLock()
PREVIEW_SOURCES = {}
FRAME_CACHE = {}
FRAME_LATEST = {}
INSPECTION_CACHE = {}
INSPECTION_TTL = 300
FRAME_LOCK = threading.Lock()
FRAME_WORKERS = threading.BoundedSemaphore(2)
ASSET_TYPES = {
    'dashboard.js': 'text/javascript; charset=utf-8',
    'work.js': 'text/javascript; charset=utf-8',
    'dashboard.css': 'text/css; charset=utf-8',
    'interface.js': 'text/javascript; charset=utf-8',
    'tools.js': 'text/javascript; charset=utf-8',
    'interface.css': 'text/css; charset=utf-8',
    'DM-Sans.ttf': 'font/ttf',
    **dict.fromkeys(('victory-faith-white.png','link.png','play.png'), 'image/png'),
}
OUTPUT=Path(os.environ.get('VF_OUTPUT',str(Path.home()/'Downloads')))
STORAGE=Path(os.environ.get('VF_STORAGE',str(Path.home()/'Library'/'Application Support'/'Victory Faith Media Downloader')))
STORAGE.mkdir(parents=True,exist_ok=True)
HISTORY=STORAGE/'history.json'
PREFERENCES=STORAGE/'preferences.json'
RUNTIME=Path(os.environ.get('VF_RUNTIME',str(ROOT)))
FFMPEG=RUNTIME/'bin'/'ffmpeg'
NODE=RUNTIME/'bin'/'node'
VENDOR=RUNTIME/'vendor'
# yt-dlp runs from an updated copy in Application Support when there is a newer one (engine.py).
ENV=dict(os.environ, PYTHONPATH=engine.python_path(STORAGE,VENDOR))
ENGINE_LOCK=threading.Lock()
# Browsers whose sign-in yt-dlp can borrow (Settings › Sign in with your browser).
BROWSERS=('safari','chrome','firefox','edge','brave')

def refresh_engine():
    with LOCK: ENV['PYTHONPATH']=engine.python_path(STORAGE,VENDOR)
# Inside Media Tools.app the server lives at Contents/Resources/tool.
BUNDLED = ROOT.name == 'tool' and ROOT.parent.name == 'Resources'
MEDIA_SUFFIXES = ('.mp4','.mov','.mkv','.mp3','.m4a','.wav','.aac','.flac','.ogg','.opus','.webm')
AUDIO_SUFFIXES = ('.mp3','.m4a','.wav','.aac','.flac','.ogg','.opus')
# The caption scripts (standard library only) also read subtitle tracks and name output folders here.
SCRIPTS = ROOT/'lyrics' if BUNDLED else ROOT.parent/'Lyric Tools'
sys.path.insert(0, str(SCRIPTS))
import caption_tracks, transcript_export, caption_groups
# New recordings go into this folder inside Downloads, one folder each, unless you chose another folder.
LIBRARY_NAME = 'Media Tools Outputs'

def default_library():
    return OUTPUT/LIBRARY_NAME

def preferences():
    try: return json.loads(PREFERENCES.read_text())
    except (OSError, ValueError): return {}

# Grey tone, 0 to 100. Since 1.16.0 the slider runs blue, cool, warm: the old coolest grey sits at 50
# and the blue end is new. A value saved on the old cool-to-warm scale is moved so it looks the same.
TONE_SCALE = 2

def old_tone(value):
    return 5 * int((50 + value / 2) / 5 + 0.5)   # halves round up, onto the slider's steps of 5

PALETTE_LIMITS = {'accent_hue': (0,359), 'grey_hue': (0,359), 'lightness': (-100,100),
                  'saturation': (0,175), 'brightness': (75,120), 'tint': (0,200),
                  'contrast': (90,120), 'highlight': (0,100), 'glow': (0,200)}
VISUAL_LIMITS = {k:v for k,v in PALETTE_LIMITS.items() if k not in ('accent_hue','grey_hue','lightness')}
VISUAL_LIMITS.update(speed=(50,175), stretch=(0,100), distance=(0,32), lift=(0,25), drift=(0,10))

def valid_look(value, palette=False):
    limits = PALETTE_LIMITS if palette else VISUAL_LIMITS
    keys = set(limits) | ({'hex'} if palette else {'hex','reduced'})
    if not isinstance(value, dict) or set(value) != keys: return False
    if not palette and type(value['reduced']) is not bool: return False
    if palette and not valid_lightness(value['lightness']): return False
    if not isinstance(value['hex'], str) or not re.fullmatch(r'(?:#[0-9a-fA-F]{6})?', value['hex']): return False
    return all(type(value[k]) is int and low <= value[k] <= high for k,(low,high) in limits.items())

def client_preferences():
    saved = preferences()
    if not valid_look(saved.get('visual')): saved.pop('visual', None)
    if not valid_look(saved.get('custom_palette'), True): saved.pop('custom_palette', None)
    warmth = saved.get('warmth')
    if not valid_warmth(warmth):
        warmth = 100 if saved.get('greys') == 'warm' else 50
    elif saved.get('tone_scale') != TONE_SCALE:
        warmth = old_tone(warmth)
    lightness = saved.get('lightness')
    if not valid_lightness(lightness): lightness = 0
    # Since 1.27.0 the accent and the grey tone are hues. Older choices keep their look.
    accent_hue = saved.get('accent_hue')
    if not valid_hue(accent_hue): accent_hue = ACCENT_HUES.get(saved.get('accent'), 274)
    grey_hue = saved.get('grey_hue')
    if not valid_hue(grey_hue): grey_hue = 265 if warmth <= 25 else 75 if warmth >= 75 else 286
    return dict(saved, destination=saved.get('destination',str(default_library())), warmth=warmth, lightness=lightness,
                accent_hue=accent_hue, grey_hue=grey_hue)

def history_records():
    try:
        return json.loads(HISTORY.read_text())
    except FileNotFoundError:
        return []

def history_rows():
    """History for readers: only rows with a file path, and only text where the page expects text.
    A damaged file (bad JSON, or a root that isn't a list, such as null) raises ValueError, like the
    writers, so every reader treats it the same way; the next download keeps the old file aside."""
    records=history_records()
    if not isinstance(records,list): raise ValueError('History is not a list')
    rows=[]
    for record in records:
        if not isinstance(record,dict) or not isinstance(record.get('file'),str): continue
        row={k:v for k,v in record.items() if not (k in ('title','date') and not isinstance(v,str))}
        request=row.get('request')
        if 'request' in row and not isinstance(request,dict): del row['request']
        elif isinstance(request,dict):
            row['request']={k:v for k,v in request.items()
                            if not (k in ('url','site','kind','title') and not isinstance(v,str))}
        rows.append(row)
    return rows

ACCENTS=('blue','violet','mint','apricot','sky','coral')
# The named accents of 1.6–1.26, as hues of the one accent (the same lightness and colourfulness).
ACCENT_HUES={'blue':274,'sky':235,'violet':301,'mint':170,'apricot':60,'coral':32}

def valid_hue(value):
    return type(value) is int and 0 <= value <= 359


def valid_warmth(value):
    return type(value) is int and 0 <= value <= 100 and value % 5 == 0

def valid_lightness(value):
    return type(value) is int and -100 <= value <= 100 and value % 5 == 0

def save_preferences(req):
    with LOCK:
        data=preferences()
        if 'kind' in req:
            if req['kind'] not in ('mp4','mov','mkv','mp3','m4a','wav','original'): raise ValueError('Invalid format')
            data['kind']=req['kind']
        if 'destination' in req:
            path=Path(str(req['destination'])).expanduser()
            if not path.is_absolute() or not path.is_dir(): raise ValueError('Choose an existing folder.')
            if not os.access(path,os.W_OK): raise ValueError('That folder is not writable.')
            data['destination']=str(path.resolve())
        if 'cookies' in req:
            if req['cookies'] not in ('',*BROWSERS): raise ValueError('Choose a supported browser.')
            data['cookies']=req['cookies']
        if 'level' in req:
            if not isinstance(req['level'],bool): raise ValueError('Invalid volume setting.')
            data['level']=req['level']
        if 'accent' in req:
            if req['accent'] not in ACCENTS: raise ValueError('Choose one of the accent colours.')
            data['accent']=req['accent']
        for key in ('accent_hue','grey_hue'):
            if key in req:
                if not valid_hue(req[key]): raise ValueError('Choose a colour on the slider.')
                data[key]=req[key]
        if 'lightness' in req:
            if not valid_lightness(req['lightness']):
                raise ValueError('Choose a lightness between -100 and 100 in steps of 5.')
            data['lightness'] = req['lightness']
        for key in ('visual','custom_palette'):
            if key not in req: continue
            if key == 'custom_palette' and req[key] is None:
                data.pop(key,None)
                continue
            if not valid_look(req[key], key == 'custom_palette'):
                raise ValueError('Invalid appearance settings.')
            data[key] = req[key]
        if 'warmth' in req:
            if not valid_warmth(req['warmth']):
                raise ValueError('Choose a grey tone between 0 and 100 in steps of 5.')
            data['warmth'] = req['warmth']
            data['tone_scale'] = TONE_SCALE
            data.pop('greys', None)  # the old Cool/Warm choice, now carried by the slider
        data.pop('appearance',None)  # left over from the old appearance settings
        data.pop('premiere_style',None)  # the retired Premiere style reminder (1.9.0)
        data.pop('caption_words',None)  # words per caption is chosen in the Premiere panel since 1.14.0
        temp=PREFERENCES.with_suffix('.tmp');temp.write_text(json.dumps(data));temp.replace(PREFERENCES)
    return data

def destination():
    """The output library: your chosen folder, or Downloads/Media Tools Outputs (made on first use)."""
    saved=preferences().get('destination')
    path=Path(saved) if saved else default_library()
    if not path.is_dir():
        if not saved or path==OUTPUT: path.mkdir(parents=True,exist_ok=True)
        else: raise ValueError('Your chosen download folder is unavailable. Choose another folder.')
    return path

def recording_folder(root, title, video_id=None):
    """A recording's own folder in the library: <title> [<video id>], with Media/ inside.
    The same video downloaded again lands in the same folder (under a new file name)."""
    name=transcript_export.safe_name(title,limit=100,fallback='Video')
    if video_id: name+=f' [{transcript_export.safe_name(video_id,limit=40)}]'
    folder=Path(root)/name
    (folder/'Media').mkdir(parents=True,exist_ok=True)
    return folder

def preview_frame(req):
    url=validate_url(req['url']);t=float(req.get('time',0))
    source=PREVIEW_SOURCES.get(url)
    if not source or time.time()-source['loaded']>3600: raise ValueError('Reload the video to refresh its preview.')
    if not math.isfinite(t) or not 0<=t<source['duration']: raise ValueError('Preview time is outside the video.')
    t=round(t,2);key=(url,t)
    with FRAME_LOCK:
        cached = FRAME_CACHE.get(key)
    if cached is None:
        # Only the newest position asked for a video is worth finishing: an older request
        # that is still waiting or decoding gives up so it doesn't hold a preview slot.
        with FRAME_LOCK:
            mine=FRAME_LATEST[url]=FRAME_LATEST.get(url,0)+1
        stale=lambda: FRAME_LATEST.get(url)!=mine
        deadline=time.time()+1
        while not FRAME_WORKERS.acquire(timeout=0.1):
            if stale(): raise ValueError('A newer position was requested.')
            if time.time()>deadline: raise ValueError('Preview is busy. Try another position.')
        try:
            if stale(): raise ValueError('A newer position was requested.')
            f=source['format'];headers=''.join(f'{k}: {v}\r\n' for k,v in f.get('http_headers',{}).items() if '\r' not in str(v) and '\n' not in str(v))
            args=[str(FFMPEG),'-v','error','-nostdin','-ss',str(t)]
            if headers: args+=['-headers',headers]
            args+=['-i',f['url'],'-an','-frames:v','1','-vf','scale=640:-2','-f','image2pipe','-vcodec','mjpeg','pipe:1']
            image=frame_image(args,stale)
            cached = 'data:image/jpeg;base64,'+base64.b64encode(image).decode()
            with FRAME_LOCK:
                if PREVIEW_SOURCES.get(url) is source:
                    FRAME_CACHE[key] = cached
                    while len(FRAME_CACHE) > 60: FRAME_CACHE.pop(next(iter(FRAME_CACHE)))
        finally:
            FRAME_WORKERS.release()
    return {'image':cached,'time':t}

def frame_image(args,stale,limit=25):
    """Run ffmpeg for one frame; stop it early if a newer position is wanted or it takes too long."""
    proc=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=ENV)
    started=time.time()
    while True:
        try:
            out,_=proc.communicate(timeout=0.2); break
        except subprocess.TimeoutExpired:
            if stale() or time.time()-started>limit:
                proc.kill(); proc.communicate()
                if stale(): raise ValueError('A newer position was requested.')
                raise ValueError('Frame preview timed out. Try another position.')
    if proc.returncode or not out.startswith(b'\xff\xd8'): raise ValueError('Frame unavailable. Reload the video or use Open original.')
    return out

def validate_url(value):
    p=urlparse(str(value)); host=(p.hostname or '').lower()
    allowed=('youtube.com','youtu.be','tiktok.com','instagram.com','facebook.com','fb.watch')
    if p.scheme!='https' or not any(host==d or host.endswith('.'+d) for d in allowed) or p.username or p.password:
        raise ValueError('Use an HTTPS YouTube, TikTok, Instagram or Facebook video link.')
    return value

def cookie_args():
    browser=preferences().get('cookies')
    return ['--cookies-from-browser',browser] if browser in BROWSERS else []

def base():
    # Retries ride out short network drops inside yt-dlp; run_with_retry handles longer ones.
    return [sys.executable,'-m','yt_dlp','--ignore-config','--no-playlist','--no-colors','--newline','--socket-timeout','30',
            '--retries','10','--fragment-retries','10','--retry-sleep','exp=1:20',*cookie_args(),'--concurrent-fragments','4','--extractor-args','youtube:skip=translated_subs','--progress-template','download:VFPROGRESS %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(info.vcodec)s %(info.acodec)s %(progress.speed)s','--progress-delta','0.3','--ffmpeg-location',str(FFMPEG),'--js-runtimes','node:'+str(NODE)]

# What yt-dlp is doing, in a few words, shown beside the stage ("Downloading · Video track · 12 of 80 MB").
STEPS=((re.compile(r'^\[Merger\]'),'Joining the video and audio'),
       (re.compile(r'^\[ExtractAudio\]'),'Extracting the audio'),
       (re.compile(r'^\[(?:VideoRemuxer|VideoConvertor)\]'),'Repackaging the video'),
       (re.compile(r'^\[Fixup\w*\]'),'Tidying up the file'),
       (re.compile(r'^\[EmbedSubtitle\]'),'Adding subtitles'),
       (re.compile(r'^\[info\] .*Downloading \d+ format'),'Choosing the best quality'),
       (re.compile(r'^\[info\] .*(?:subtitles|Writing video subtitles)',re.I),'Getting subtitles'),
       (re.compile(r'^\[(?:hlsnative|dashsegments)\] Downloading (?:m3u8|MPD)? ?manifest',re.I),'Reading the stream list'),
       (re.compile(r'^\[(?:hlsnative|dashsegments)\] Total fragments: (\d+)'),'Downloading in {} pieces'))
SITE=re.compile(r'^\[([A-Za-z][\w:]*)\] [^\s:]+: (?:Downloading|Extracting)')
SITE_NAMES={'youtube':'YouTube','tiktok':'TikTok','instagram':'Instagram','facebook':'Facebook','vimeo':'Vimeo',
            'twitter':'X','generic':'the website'}
NOT_SITES={'info','download','hlsnative','dashsegments','ffmpeg'}

def activity(line):
    """A short description of a yt-dlp output line, or None when it says nothing worth showing."""
    for pattern,text in STEPS:
        match=pattern.search(line)
        if match: return text.format(*match.groups())
    match=SITE.match(line)
    if match:
        key=match[1].split(':')[0]
        if key.lower() not in NOT_SITES:
            return 'Talking to '+SITE_NAMES.get(key.lower(),key)
    return None

def size(n):
    if n>=1e9: return f'{n/1e9:.1f} GB'
    if n>=1e8: return f'{n/1e6:.0f} MB'
    if n>=1e6: return f'{n/1e6:.1f} MB'
    return f'{max(n,0)/1e3:.0f} KB'

def transfer_detail(fields):
    """'Video track · 12.4 of 80 MB · 3.1 MB/s' from a VFPROGRESS line's fields."""
    def number(i):
        try: value=float(fields[i])
        except (IndexError,ValueError): return 0.0
        return value if value>0 and value==value else 0.0
    vcodec=fields[5] if len(fields)>5 else 'NA'; acodec=fields[6] if len(fields)>6 else 'NA'
    parts=[]
    if vcodec=='none' and acodec not in ('none','NA'): parts.append('Audio track')
    elif acodec=='none' and vcodec not in ('none','NA'): parts.append('Video track')
    received=number(2); total=number(3) or number(4)
    if total:
        done,whole=size(received),size(total)
        parts.append(f'{done[:-3]} of {whole}' if done[-3:]==whole[-3:] else f'{done} of {whole}')
    elif received: parts.append(size(received))
    speed=number(7)
    if speed: parts.append(size(speed)+'/s')
    return ' · '.join(parts) or None

def run(job, args, env=None):
    with LOCK:
        if job.get('cancel'): raise InterruptedError('Cancelled')
        proc=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,env=env or ENV,start_new_session=True)
        job['proc']=proc
    lines=[]
    for line in proc.stdout:
        lines.append(line)
        with LOCK:
            if line.startswith('VFSTAGE '):
                job['stage']=line[len('VFSTAGE '):].strip()[:120]
            elif line.startswith('VFPHASE '):
                # VFPHASE lo hi expected-seconds stage text (expected 0 = the phase reports fractions)
                fields=line.split(None,4)
                try:
                    lo,hi,expected=float(fields[1]),float(fields[2]),float(fields[3])
                    if 0<=lo<=hi<=100:
                        progress.phase(job,lo,hi,(fields[4].strip()[:120] if len(fields)>4 else None),expected or None)
                except (IndexError,ValueError): pass
            elif line.startswith('VFFRACTION '):
                try: progress.fraction(job,float(line.split()[1]))
                except (IndexError,ValueError): pass
            elif line.startswith('VFPARTS '):
                # Sizes of each part (video, audio) before the transfer starts, so the
                # bar counts the whole download from the first byte.
                try:
                    parts=json.loads(line[len('VFPARTS '):])
                    if isinstance(parts,list) and not job.get('is_section'):
                        length=float(job.get('media_duration') or 0)
                        totals={}
                        for part in parts:
                            if not isinstance(part,dict) or not part.get('format_id'): continue
                            size=float(part.get('filesize') or part.get('filesize_approx') or 0)
                            if not size and part.get('tbr') and length: size=float(part['tbr'])*125*length
                            totals[str(part['format_id'])]=size
                        if totals and all(totals.values()): job['totals']=totals
                except (TypeError,ValueError): pass
            elif line.startswith('VFRESULT '):
                try:
                    result=json.loads(line[len('VFRESULT '):])
                    if isinstance(result,dict):
                        job['result']=result
                        files=result.get('files') if isinstance(result.get('files'),dict) else {}
                        main=files.get('premiere') or files.get('share') or result.get('srt')
                        if isinstance(main,str): job['file']=main
                except ValueError:
                    pass
            elif line.startswith('VFSOURCE '):
                try:
                    source = json.loads(line[len('VFSOURCE '):])
                    if isinstance(source, dict):
                        job['selected_source'] = source
                        ids = str(source.get('format_id') or '').split('+')
                        size = float(source.get('filesize') or source.get('filesize_approx') or 0)
                        if not job.get('is_section') and len(ids) == 1 and size and not job.get('totals'):
                            job['totals'] = {ids[0]: size}
                except (TypeError, ValueError):
                    pass
            elif line.startswith('VFPROGRESS '):
                mark_transfer(job)
                fields=line.split()
                if len(fields)>=5:
                    fid=fields[1]
                    try: received=float(fields[2])
                    except ValueError: received=0
                    totals=job.setdefault('totals',{})
                    for raw_total in fields[3:5]:
                        try:
                            # The live total from yt-dlp is better than the estimate made before the start.
                            if float(raw_total)>0: totals[fid]=float(raw_total); break
                        except ValueError: pass
                    job.setdefault('received',{})[fid]=received
                    if totals and all(x>0 for x in totals.values()):
                        progress.fraction(job,sum(min(job['received'].get(k,0),v) for k,v in totals.items())/sum(totals.values()))
                if job.get('stage') != 'Processing':
                    job['stage']='Downloading'
                    job['detail']=transfer_detail(fields)
            elif line.startswith(('out_time_us=', 'out_time_ms=')):
                if job.get('direct_transfer'):
                    mark_transfer(job)
                try: progress.fraction(job,int(line.split('=')[1])/1000000/job['process_duration'])
                except (ValueError,KeyError,ZeroDivisionError): pass
            elif 'time=' in line and job.get('process_duration'):
                match=re.search(r'time=(\d+):(\d+):([\d.]+)',line)
                if match:
                    elapsed=int(match[1])*3600+int(match[2])*60+float(match[3])
                    progress.fraction(job,elapsed/job['process_duration'])
            elif line.startswith(('[Merger]','[VideoRemuxer]','[ExtractAudio]')) and job.get('stage')!='Processing':
                lo,hi,expected=job.get('after_transfer',(90,95,5))
                progress.phase(job,lo,hi,'Processing',expected)
            if not line.startswith(('VF','{')):
                step=activity(line)
                if step: job['detail']=step
            if not line.startswith(('{', 'VFSOURCE ', 'VFRESULT ')): job['log']=(job.get('log','')+line)[-12000:]
    proc.stdout.close()
    code=proc.wait()
    with LOCK: job.pop('proc',None)
    if job.get('cancel'): raise InterruptedError('Cancelled')
    if code: raise RuntimeError(''.join(lines)[-2000:] or 'Download failed. Try loading the link again.')
    return ''.join(lines)

# A dropped or flaky connection, as yt-dlp and FFmpeg report it.
NETWORK=re.compile(r'(timed? ?out|Connection (?:reset|refused|aborted)|Network is unreachable|No route to host|'
                   r'Temporary failure in name resolution|nodename nor servname|Name or service not known|'
                   r'Remote end closed|IncompleteRead|ECONNRESET|Broken pipe|urlopen error|HTTP Error 50[234]|'
                   r'Got error: .*(?:read|connection)|The network connection was lost|Internet connection appears to be offline)',re.I)

def browser_name(): return {'safari':'Safari','chrome':'Chrome','firefox':'Firefox','edge':'Edge','brave':'Brave'}.get(preferences().get('cookies'),'')

def explain(text):
    """yt-dlp's error, said plainly with what to do about it. The full output stays under Details."""
    text=str(text); browser=browser_name()
    # Match against yt-dlp's error lines only: its normal output ("Deleting original file…") misleads.
    errors=[line[6:].strip() for line in text.splitlines() if line.startswith('ERROR:')]
    subject='\n'.join(errors) if errors else text
    sign_in=(f'Media Tools is using your {browser} sign-in; make sure that account can open the video in {browser}.'
             if browser else 'Turn on Sign in with your browser in Settings, then try again.')
    rules=[
        (r'Sign in to confirm you.?re not a bot', 'YouTube wants to confirm you’re not a bot. '+sign_in),
        (r'(could not find|failed to (?:load|decrypt)|unable to (?:read|get key for)).{0,40}cookie|cookies? database|Cookies\.binarycookies|keyring',
         f'Media Tools couldn’t read your {browser or "browser"} sign-in. '+(
             'For Safari, allow Media Tools under System Settings › Privacy & Security › Full Disk Access, or choose Chrome in Settings.'
             if browser=='Safari' else f'Make sure {browser or "that browser"} is installed and signed in, and allow access if your Mac asks.')),
        (r'Private video|This video is private|is private\b', 'This video is private. Only people the uploader shared it with can open it. '+sign_in),
        (r'confirm your age|age.restricted|inappropriate for some users', 'This video is age-restricted. '+sign_in),
        (r'login required|log ?in to|sign in to|requires? (?:authentication|login)|rate-limit reached or login|use --cookies|account (?:is )?required|members.only|join this channel',
         'This video needs a signed-in account. '+sign_in),
        (r'not (?:made )?available in your country|geo.?restrict|blocked it in your country', 'This video isn’t available in your country.'),
        (r'HTTP Error 429|Too Many Requests|rate.?limit', 'The site is limiting downloads right now. Wait a few minutes and try again.'),
        (r'Unsupported URL', 'This link isn’t a video page Media Tools can read. Copy the link from the video itself (Share › Copy link).'),
        (r'Premieres in|live event will begin|is (?:still )?live|is_live', 'This video hasn’t started yet or is still live. Try again once it has finished.'),
        (r'Video unavailable|has been removed|no longer available|does not exist|HTTP Error 404|account .{0,20}terminated|(?:video|post) (?:has been|was) deleted',
         'This video is unavailable. It may have been removed, or the link may be wrong.'),
        (r'Requested format is not available', 'The chosen quality isn’t available for this video. Choose Highest available or another quality.'),
        (r'No space left on device', 'Your Mac is out of storage space. Free up some space and try again.'),
        (r'Unable to extract|Unable to download (?:JSON|API)|nsig|n challenge|Signature extraction|Please report this issue|KeyError|unexpected response|player response',
         'This site changed how it serves videos. Update the download engine in Settings, then try again.'),
    ]
    for pattern,message in rules:
        if re.search(pattern,subject,re.I): return message
    if NETWORK.search(subject): return 'The internet connection dropped and didn’t come back in time. Check your connection and try again.'
    # Already a sentence of ours: keep it. Otherwise show yt-dlp's own last error line, shortened.
    if errors: return errors[-1][:300]
    return text if len(text)<300 and '\n' not in text.strip() else 'The download failed. Details has the full report.'

def run_with_retry(job,args,attempts=3,waits=(5,15)):
    """Run yt-dlp again when the connection drops; it continues the partly downloaded file."""
    for attempt in range(attempts):
        try:
            return run(job,args)
        except RuntimeError as error:
            lines=[l for l in str(error).splitlines() if l.startswith('ERROR:')] or [str(error)]
            if attempt==attempts-1 or not NETWORK.search('\n'.join(lines)) or job.get('cancel'): raise
            stage=job.get('stage')
            for left in range(waits[min(attempt,len(waits)-1)],0,-1):
                job['stage']=f'Connection dropped. Trying again in {left} s (attempt {attempt+2} of {attempts})'
                time.sleep(1)
                if job.get('cancel'): raise InterruptedError('Cancelled')
            job['stage']=stage

def mark_transfer(job):
    if 'transfer_ms' not in job and 'download_started_at' in job:
        job['transfer_ms'] = round((time.monotonic() - job['download_started_at']) * 1000)

def read_info(raw):
    for line in reversed(raw.splitlines()):
        if line.startswith('{'):
            return json.loads(line)
    raise RuntimeError('Could not read the video information. Try loading the link again.')

def metadata(job, request):
    url = validate_url(request['url'])
    started = time.monotonic()
    # yt-dlp can't report how far along it is in reading a page; most links take a few seconds.
    progress.phase(job, 0, 97, 'Reading video information', expected=4)
    raw = run_with_retry(job, base()+['--dump-single-json','--skip-download',url], waits=(3,8))
    job['inspection_ms'] = round((time.monotonic()-started)*1000)
    data = read_info(raw)
    if data.get('is_live'): raise ValueError('This stream is still live. Use a finished video.')
    if not data.get('duration'): raise ValueError('Could not read this video’s duration.')
    if data.get('formats') and data.get('webpage_url'):
        with LOCK:
            INSPECTION_CACHE.pop(url, None)
            INSPECTION_CACHE[url] = (time.monotonic(), raw)
            while len(INSPECTION_CACHE) > 8:
                INSPECTION_CACHE.pop(next(iter(INSPECTION_CACHE)))
    with FRAME_LOCK:
        PREVIEW_SOURCES.pop(url, None)
        for key in list(FRAME_CACHE):
            if key[0] == url: del FRAME_CACHE[key]
    candidates=[f for f in data.get('formats',[]) if f.get('vcodec','none')!='none' and f.get('url') and f.get('height')]
    if candidates:
        f=min(candidates,key=lambda f:(abs(f['height']-360),f.get('protocol')!='https'))
        f=dict(f);f.setdefault('http_headers',data.get('http_headers',{}))
        with FRAME_LOCK:
            PREVIEW_SOURCES[url] = {'format':f,'duration':data['duration'],'loaded':time.time()}
            while len(PREVIEW_SOURCES)>10: PREVIEW_SOURCES.pop(next(iter(PREVIEW_SOURCES)))
    langs=subtitle_choices(data)
    job['result']={'site':data.get('extractor_key',''),'thumbnail':data.get('thumbnail'),'id':data['id'],'url':request['url'],'title':data.get('title','Video'),'duration':data['duration'], 'heights':sorted({f['height'] for f in data.get('formats',[]) if f.get('height') and f.get('vcodec','none')!='none'},reverse=True),'subtitles':langs}

def subtitle_choices(data):
    """The subtitle tracks a video has: uploaded ones and YouTube's automatic ones (not translations)."""
    langs=[]
    for source, kind in [('subtitles','Uploaded'),('automatic_captions','YouTube auto-captions')]:
        for code, tracks in (data.get(source) or {}).items():
            tracks=[t for t in tracks if 'tlang' not in parse_qs(urlparse(t.get('url','')).query)]
            if code=='live_chat' or not tracks: continue
            if source=='automatic_captions' and code+'-orig' in data.get(source,{}): continue
            name=tracks[0].get('name',code)
            langs.append({'value':kind+'|'+code,'label':f'{name} — {kind}','language':code,'name':name,
                          'source':'uploaded' if kind=='Uploaded' else 'auto'})
    # English first, then uploaded before automatic, then by name.
    langs.sort(key=lambda x:(not x['language'].startswith('en'),x['source']!='uploaded',x['label']))
    return langs

def track_choice(value):
    """('Uploaded'|'YouTube auto-captions', language) from a subtitle menu value."""
    try: kind,code=str(value).split('|',1)
    except ValueError: raise ValueError('Invalid caption selection') from None
    if kind not in ('Uploaded','YouTube auto-captions') or not re.fullmatch(r'[\w.-]+',code): raise ValueError('Invalid caption selection')
    return kind,code

def fetch_track(job,url,choice,folder):
    """Download one subtitle track as YouTube serves it (JSON3 keeps word times), without the video.

    Exactly one language is asked for, and of the formats that arrive the first in
    caption_tracks.TRACK_FORMATS is used, so the same choice always gives the same file."""
    kind,code=track_choice(choice)
    folder.mkdir(parents=True,exist_ok=True)
    try:
        run_with_retry(job,base()+['--skip-download','--write-subs' if kind=='Uploaded' else '--write-auto-subs',
                                   '--sub-langs','^'+re.escape(code)+'$','--sub-format','json3/vtt/srt/best',
                                   '-o',str(folder/'track.%(ext)s'),validate_url(url)],waits=(3,8))
    except RuntimeError as error:
        raise ValueError(explain(error)) from None
    return caption_tracks.pick_track(folder,code),kind,code

def save_subtitles(job,req,target,folder,section):
    """Fetch the requested track and put it beside the saved recording: the original track (full
    length, for later caption runs) and an SRT for this file (trimmed to the section, starting at 0)."""
    raw,kind,code=fetch_track(job,req['url'],req['subtitle'],folder/'YouTube subtitles')
    cues,precision=caption_tracks.read_track(raw)
    if section: cues=caption_tracks.clip(cues,section['start'],section['end'])
    if not cues: raise ValueError('The subtitles have no captions inside the part you saved.')
    label='uploaded' if kind=='Uploaded' else 'auto'
    original=target.with_name(f'{target.stem}.youtube-{label}.{code}{raw.suffix}')
    srt=target.with_suffix('.srt')
    shutil.copyfile(raw,original)
    srt.write_text(caption_tracks.to_srt(cues),encoding='utf-8')
    return {'srt':str(srt),'raw':str(original),'language':code,'source':label,'precision':precision}

def selection(req):
    start=float(req.get('start',0)); end=float(req['end']); duration=float(req['duration'])
    if not (0<=start<end<=duration and duration<864000): raise ValueError('Choose a valid start and end inside the video.')
    kind=req.get('kind'); quality=str(req.get('quality'))
    if kind not in ('mp4','mov','mkv','mp3','original','m4a','wav'): raise ValueError('Invalid format.')
    if kind=='mp3' and quality not in {'320','256','192','160','128','96','64'}: raise ValueError('Invalid MP3 quality.')
    if kind in ('mp4','mov','mkv') and quality!='best' and (not quality.isdigit() or not 1<=int(quality)<=16384): raise ValueError('Invalid video quality.')
    return start,end,duration,kind,quality

def media_args(req, folder):
    start,end,duration,kind,quality=selection(req)
    cmd=base()+['--no-overwrites','-o',str(folder/'media.%(ext)s')]
    if kind in ('mp3','original','m4a','wav'):
        cmd+=['-f','bestaudio/best','-x','--audio-format','best' if kind=='original' else kind]
        if kind=='mp3': cmd+=['--audio-quality',quality+'K']
    else:
        cap='' if quality=='best' else '[height<='+quality+']'
        cmd+=['-f','bestvideo'+cap+'+bestaudio/best'+cap,'--merge-output-format','mkv' if kind in ('mkv','mov') else 'mp4','--remux-video','mkv' if kind in ('mkv','mov') else 'mp4']
    if start>0 or end<duration-.01:
        cmd+=['--download-sections',f'*{start:.3f}-{end:.3f}']
        if req.get('precise'): cmd+=['--force-keyframes-at-cuts']
    return cmd+[validate_url(req['url'])]

def stamp(seconds):
    ms=round(seconds*1000); h,ms=divmod(ms,3600000); m,ms=divmod(ms,60000); s,ms=divmod(ms,1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'

def trim_srt(text,start,end):
    cues=[]
    pattern=r'(\d+):(\d+):(\d+)[,.](\d+)\s+-->\s+(\d+):(\d+):(\d+)[,.](\d+)'
    for block in re.split(r'\n\s*\n',text.strip()):
        match=re.search(pattern,block)
        if not match: continue
        n=list(map(int,match.groups())); a=n[0]*3600+n[1]*60+n[2]+n[3]/1000; b=n[4]*3600+n[5]*60+n[6]+n[7]/1000
        if b<=start or a>=end: continue
        body=block[match.end():].split('\n',1)
        if len(body)<2: continue
        cues.append(f'{len(cues)+1}\n{stamp(max(a,start)-start)} --> {stamp(min(b,end)-start)}\n{body[1].strip()}\n')
    return '\n'.join(cues)

def cached_input(url, folder):
    with LOCK:
        saved = INSPECTION_CACHE.get(url)
        if saved is None or time.monotonic()-saved[0] > INSPECTION_TTL:
            return [url]
        raw = saved[1]
    # Use only metadata obtained locally from our own extractor.
    info = read_info(raw)
    info['webpage_url'] = url
    path = folder/'source.info.json'
    path.write_text(json.dumps(info))
    path.chmod(0o600)
    return ['--load-info-json',str(path)]

def direct_cut(job, req, folder, source):
    start, end, _, kind, quality = selection(req)
    if kind in ('mp3','m4a','wav','original'):
        inputs = input_args(source, start)
        audio_opts = {
            'mp3':['-c:a','libmp3lame','-b:a',quality+'k'],
            'm4a':['-c:a','aac','-b:a','256k'],
            'wav':['-c:a','pcm_s24le'],
            'original':['-c:a','copy'],
        }[kind]
        ext = source.get('ext','m4a') if kind == 'original' else kind
        maps = ['-vn']
        codecs = audio_opts
    else:
        formats = source.get('requested_formats') or [source]
        inputs = []
        for stream in formats:
            inputs.extend(input_args(stream,start,source.get('http_headers',{})))
        video_index = next(i for i,f in enumerate(formats) if f.get('vcodec','none') != 'none')
        audio_index = next((i for i,f in enumerate(formats) if f.get('acodec','none') != 'none'),None)
        maps = ['-map',f'{video_index}:v:0']
        if audio_index is not None:
            maps.extend(['-map',f'{audio_index}:a:0'])
        ext = kind
        codecs = prores_options() if kind == 'mov' else [
            '-c:v','libx264','-crf','18','-preset','fast','-pix_fmt','yuv420p','-c:a','aac','-b:a','320k',
        ]
    job.update(process_duration=end-start, direct_transfer=True)
    progress.phase(job, 8, 92, 'Processing section')
    try:
        run(job,[str(FFMPEG),'-nostdin','-n',*inputs,*maps,'-t',str(end-start),*codecs,
                 '-progress','pipe:1',str(folder/('media.'+ext))])
    finally:
        job.pop('direct_transfer',None)

def input_args(stream, start, fallback=None):
    headers = ''.join(f'{k}: {v}\r\n' for k,v in stream.get('http_headers',fallback or {}).items()
                      if all(c not in str(k) and c not in str(v) for c in '\r\n'))
    return ['-ss',str(start),*(['-headers',headers] if headers else []),'-i',stream['url']]

# Even volume: EBU R128 loudness normalisation to -16 LUFS with peaks under -1.5 dBTP, so clips
# from different channels play back at a similar level. Only the audio is re-encoded.
LOUDNESS='loudnorm=I=-16:TP=-1.5:LRA=11'

def level_args(kind, quality):
    audio={'mp3':['-c:a','libmp3lame','-b:a',f'{quality}k'],'m4a':['-c:a','aac','-b:a','256k'],
           'wav':['-c:a','pcm_s24le'],'mov':['-c:a','pcm_s24le']}.get(kind,['-c:a','aac','-b:a','320k'])
    video=['-map','0:v:0','-c:v','copy'] if kind in ('mp4','mov','mkv') else ['-vn']
    return [*video,'-map','0:a:0?','-af',LOUDNESS,'-ar','48000',*audio]

def level_audio(job, final, folder, kind, quality):
    out=folder/('levelled'+final.suffix)
    run(job,[str(FFMPEG),'-nostdin','-n','-i',str(final),*level_args(kind,quality),'-progress','pipe:1',str(out)])
    final.unlink(missing_ok=True)
    return out

def prores_options():
    return ['-c:v','prores_ks','-profile:v','3','-pix_fmt','yuv422p10le','-c:a','pcm_s24le']

def download(job,req):
    start,end,duration,kind,quality = selection(req)
    url = validate_url(req['url'])
    req.pop('compatible',None)
    output = destination()
    check_destination(output)
    clean_staging()
    folder = STORAGE/'staging'/uuid.uuid4().hex
    folder.mkdir(parents=True,mode=0o700)
    is_section = start > 0 or end < duration-.01
    audio_only = kind in ('mp3','m4a','wav','original')
    # "Original audio" promises the untouched stream, so it is never re-encoded for volume.
    level = req.get('level') is True and kind != 'original'
    job.update(folder=str(folder), download_started_at=time.monotonic(), is_section=is_section,
               media_duration=end-start)
    progress.phase(job, 0, 2, 'Preparing download', expected=1)
    source_input = cached_input(url,folder)
    if is_section and (audio_only or req.get('precise')):
        cap = '' if quality == 'best' else '[height<='+quality+']'
        fmt = 'bestaudio/best' if audio_only else 'bestvideo'+cap+'+bestaudio/best'+cap
        inspect = base()+['-f',fmt,'--dump-single-json','--skip-download']
        source = None
        try:
            progress.phase(job, 2, 8, 'Finding the source', expected=3)
            source = read_info(run(job,inspect+source_input))
            direct_cut(job,req,folder,source)
        except (RuntimeError, ValueError) as error:
            # A stale signed URL can survive format selection and fail only when FFmpeg opens it.
            if len(source_input) == 1:
                raise
            if source is not None and not re.search(
                r'(HTTP (?:error )?(?:401|403|404|410)|Unauthorized|Forbidden|expired|access denied|Not Found)',
                str(error),re.I
            ):
                raise
            for path in folder.glob('media.*'):
                path.unlink()
            # Starting over: the figure holds where it is while the source is fetched again.
            progress.phase(job, 8, 92, 'Refreshing source', expected=30)
            source = read_info(run(job,inspect+[url]))
            direct_cut(job,req,folder,source)
    else:
        # yt-dlp refreshes the validated webpage URL if cached metadata fails to download.
        command = media_args(req,folder)[:-1]
        # Limit the emitted metadata to the selected format's codec, title and size.
        report = 'before_dl:VFSOURCE %(.{title,id,acodec,format_id,filesize,filesize_approx})j'
        parts = 'before_dl:VFPARTS %(requested_formats.:.{format_id,filesize,filesize_approx,tbr})j'
        job.update(process_duration=end-start)
        # The transfer is measured. What follows (joining video and audio, converting) is not, so it
        # gets a time estimate from the media length: about a second per minute, more for MP3/WAV.
        length = end-start
        after = (max(3, length/60) if not audio_only else max(3, length/25))
        transfer_end = 55 if kind == 'mov' else 88
        job['after_transfer'] = (transfer_end, transfer_end+5 if kind == 'mov' else (92 if level else 95), after)
        progress.phase(job, 2, transfer_end, 'Starting transfer')
        try:
            run_with_retry(job,command+['--print',report,'--print',parts,'--no-simulate','--progress']+source_input)
        except RuntimeError as error:
            if kind == 'mp4' and re.search(r'(incompatible|remux|merg|requested format|mp4.*error)', str(error),re.I):
                raise RuntimeError('Could not save this source as MP4 at the selected quality. Try a different quality or MKV.') from error
            raise
        source = job.pop('selected_source',{})
    req['title'] = source.get('title') or req.get('title') or 'Video'
    formats = source.get('requested_formats') or [source]
    expect_audio = any(f.get('acodec') not in (None,'none') for f in formats)
    media=[f for f in folder.iterdir() if f.is_file() and f.suffix in ('.mp4','.mov','.mkv','.mp3','.m4a','.wav','.opus','.ogg','.webm','.aac','.flac')]
    if len(media)!=1: raise RuntimeError('Could not identify the completed media file. Details are retained for troubleshooting.')
    final=media[0]
    if kind == 'mp4' and final.suffix != '.mp4':
        raise RuntimeError('Could not save this source as MP4 at the selected quality. Try a different quality or MKV.')
    if kind == 'mov' and final.suffix != '.mov':
        converted = folder/'converted.mov'
        job.update(process_duration=end-start)
        progress.phase(job,60,92 if level else 95,'Converting to ProRes')
        run(job,[str(FFMPEG),'-nostdin','-n','-i',str(final),*prores_options(),'-progress','pipe:1',str(converted)])
        final = converted
    if level:
        job.update(process_duration=end-start)
        progress.phase(job,92,95,'Evening out the volume')
        final = level_audio(job,final,folder,kind,quality)
    progress.phase(job,95,96,'Checking the file',expected=1)
    probe=json.loads(run(job,[str(RUNTIME/'bin'/'ffprobe'),'-v','error','-show_format','-show_streams','-of','json',str(final)]))
    if float(probe.get('format',{}).get('duration',0))<=0 or not probe.get('streams'): raise RuntimeError('The output could not be verified.')
    if kind in ('mp4','mov','mkv') and not any(x.get('codec_type')=='video' for x in probe['streams']): raise RuntimeError('The output has no video stream.')
    if (audio_only or expect_audio) and not any(x.get('codec_type')=='audio' for x in probe['streams']):
        raise RuntimeError('The output is missing its audio stream. Try loading the source again.')
    title=transcript_export.safe_name(req.get('title') or 'Video',limit=150,fallback='Video')
    video_id=source.get('id') or youtube_id(url)
    progress.phase(job,96,98,'Saving')
    home=recording_folder(output,req.get('title') or 'Video',video_id)
    target=publish_file(job,final,home/'Media',title,with_captions=bool(req.get('subtitle')))
    job['file']=str(target)
    actual=float(probe['format']['duration'])
    # Where this file starts in the original: exact for audio and Precise cut, otherwise at a keyframe.
    section=None
    if is_section:
        section={'start':round(start,3),'end':round(end,3),
                 'exact':bool(audio_only or req.get('precise')) and abs(actual-(end-start))<=0.5}
    # The file is in your folder now: record it straight away, so cancelling captions or a
    # problem with History can't leave a real file unlisted or reported as a failure.
    warnings=[]
    record={'file':str(target),'title':req.get('title'),'date':time.strftime('%Y-%m-%d %H:%M'),'request':req,
            'folder':str(home),'video_id':video_id,'duration':round(actual,3)}
    if section: record['section']=section
    try:
        add_history(record)
    except OSError as error:
        warnings.append(f'Saved, but it could not be added to History: {error}')
    progress.phase(job,98,99.9,'Finishing',expected=4 if req.get('subtitle') else 1)

    if is_section and abs(actual-(end-start))>0.5:
        warnings.append(f'Fast cut is {actual:.1f}s instead of {end-start:.1f}s due to keyframes. Choose Precise cut for exact boundaries.')
    captions=None
    if req.get('subtitle'):
        try:
            captions=save_subtitles(job,req,target,folder,section)
            try: update_history(str(target),{'captions':captions})
            except (OSError,ValueError): pass
        except InterruptedError: raise
        except Exception as e:
            warnings.append(f'The recording is saved, but its subtitles couldn’t be fetched ({e}). '
                            'You can get them later from Captions.')
    (folder/'Download details.json').write_text(json.dumps({**req,'warnings':warnings},indent=2))
    job['result']={'file':str(target),'warnings':warnings,'folder':str(home),'captions':captions}
    shutil.rmtree(folder)
    job.update(percent=100,stage='Complete')

# Links may arrive joined together (a paste into a one-line field loses its line breaks).
LINK=re.compile(r'https://.*?(?=https://|[\s<>"\',]|$)')
# What one download leaves on the job; cleared before the next link in a list starts.
ITEM_KEYS=('totals','received','selected_source','is_section','process_duration','after_transfer','download_started_at',
           'transfer_ms','media_duration','folder','result','file','direct_transfer','span','phase_started','expected','inspection_ms','detail')

def links_in(text, limit=20):
    """The supported video links in some text, in order, without repeats."""
    found=[]
    for match in LINK.findall(str(text)):
        url=match.rstrip('.,;:)]}')
        try: validate_url(url)
        except ValueError: continue
        if url not in found: found.append(url)
        if len(found)==limit: break
    return found

def download_batch(job,req):
    """Several links, one after another, each saved as a whole video with the same export settings."""
    urls=req.get('urls')
    if not isinstance(urls,list) or not 1<=len(urls)<=20: raise ValueError('Paste between 1 and 20 links.')
    urls=links_in(' '.join(str(u) for u in urls))
    if not urls: raise ValueError('Use HTTPS YouTube, TikTok, Instagram or Facebook video links.')
    kind=req.get('kind'); quality=str(req.get('quality'))
    selection({'start':0,'end':1,'duration':1,'kind':kind,'quality':quality})  # checks format and quality
    check_destination(destination())
    items=[{'url':u,'title':None,'state':'waiting'} for u in urls]
    job['items']=items
    share=100/len(items)
    for i,item in enumerate(items):
        if job.get('cancel'): raise InterruptedError('Cancelled')
        for key in ITEM_KEYS: job.pop(key,None)
        item['state']='running'; start=i*share
        try:
            job['scale']=(start,share*0.12)
            metadata(job,{'url':item['url']})
            info=job.pop('result')
            item['title']=info['title']
            job['scale']=(start+share*0.12,share*0.88)
            download(job,{'url':item['url'],'title':info['title'],'site':info['site'],'start':0,'end':info['duration'],
                          'duration':info['duration'],'kind':kind,'quality':quality,'level':req.get('level') is True})
            item.update(state='done',file=job.get('file'),warnings=(job.get('result') or {}).get('warnings',[]))
        except InterruptedError:
            item['state']='cancelled'
            for later in items[i+1:]: later['state']='cancelled'
            raise
        except Exception as error:
            item.update(state='failed',error=explain(error))
            job['log']=(job.get('log','')+f'\n[{item["url"]}] {error}\n')[-12000:]
            folder=job.get('folder')
            if folder and Path(folder).parent==STORAGE/'staging': shutil.rmtree(folder,ignore_errors=True)
        finally:
            job.pop('scale',None)
            job['percent']=start+share   # this link's share is finished, whatever happened
    for key in ITEM_KEYS: job.pop(key,None)
    saved=[item for item in items if item['state']=='done']
    job['result']={'items':items}
    if not saved:
        raise RuntimeError('None of the links could be downloaded. '+items[0].get('error',''))
    job['summary']=f'Saved {len(saved)} of {len(items)}.' if len(saved)<len(items) else f'Saved all {len(items)}.'
    job.update(percent=100,stage='Complete')

def check_destination(output):
    """Fail at the start, not after a long download, if the chosen folder can't take new files."""
    probe=output/('.vf-check-'+uuid.uuid4().hex)
    try:
        with open(probe,'xb') as handle: handle.write(b'ok')
    except OSError as error:
        raise ValueError(f'Media Tools can’t save to “{output}”: {error.strerror or error}. Choose another folder.') from None
    finally:
        probe.unlink(missing_ok=True)

def publish_file(job,final,output,title,with_captions=False):
    # output: the recording's Media folder. title: an already safe file name (see transcript_export.safe_name).
    """Copy the finished file into the folder under a name that is never already taken.

    The copy goes to a hidden temporary name first and is measured and cancellable; only a
    complete copy takes the real name. Hard links make that last step atomic, and on drives
    without them (exFAT and some network volumes) the name is reserved first, then filled.
    """
    publish=output/('.vf-'+uuid.uuid4().hex+'.tmp')
    total=max(1,final.stat().st_size); done=0
    try:
        with open(final,'rb') as source, open(publish,'xb') as out:
            while chunk:=source.read(4<<20):
                if job.get('cancel'): raise InterruptedError('Cancelled')
                out.write(chunk); done+=len(chunk)
                progress.fraction(job,done/total)
        if job.get('cancel'): raise InterruptedError('Cancelled')
        n=1
        while True:
            name=title+(f' ({n})' if n>1 else '')
            target=output/(name+final.suffix); n+=1
            if with_captions and target.with_suffix('.srt').exists(): continue
            try:
                os.link(publish,target); return target
            except FileExistsError:
                continue
            except OSError:
                pass
            try:
                with open(target,'xb'): pass   # reserve the name; fails if someone else has it
            except FileExistsError:
                continue
            try:
                os.replace(publish,target); return target
            except OSError:
                target.unlink(missing_ok=True); raise
    finally:
        publish.unlink(missing_ok=True)

def add_history(record):
    """Put a saved file at the top of History. A damaged History file is kept aside, not overwritten."""
    try:
        records=history_records()
        if not isinstance(records,list): raise ValueError('History is not a list')
    except ValueError:
        HISTORY.replace(HISTORY.with_name(f'history.damaged-{time.strftime("%Y%m%d-%H%M%S")}.json'))
        records=[]
    records.insert(0,record)
    temp=HISTORY.with_suffix('.tmp'); temp.write_text(json.dumps(records[:200])); temp.replace(HISTORY)

def update_history(path, fields):
    """Add details to the History row for a saved file (for example its subtitles, once fetched)."""
    with LOCK:
        records=history_records()
        if not isinstance(records,list): raise ValueError('History is not a list')
        for record in records:
            if isinstance(record,dict) and record.get('file')==path:
                record.update(fields); break
        else: return
        temp=HISTORY.with_suffix('.tmp'); temp.write_text(json.dumps(records[:200])); temp.replace(HISTORY)

def youtube_id(url):
    p=urlparse(str(url or '')); host=(p.hostname or '').lower()
    if host=='youtu.be' or host.endswith('.youtu.be'): return p.path.strip('/').split('/')[0] or None
    if host=='youtube.com' or host.endswith('.youtube.com'):
        if p.path.startswith(('/shorts/','/live/','/embed/')): return p.path.split('/')[2] or None
        return (parse_qs(p.query).get('v') or [None])[0]
    return None

# ---------- Choosing a recording for captions ----------

def same_file(a,b):
    norm=lambda p: unicodedata.normalize('NFC',os.path.normcase(os.path.abspath(str(p))))
    return norm(a)==norm(b)

def record_for(path):
    """The History row for a saved file, if this recording was downloaded here."""
    try: records=history_rows()
    except (OSError,ValueError): return None
    for record in records:
        if same_file(record['file'],path):
            return record
    return None

def missing_drive(path):
    """The name of an external drive (or Windows drive letter) that the path is on but isn't connected."""
    parts=Path(path).parts
    if len(parts)>2 and parts[0] in ('/','\\') and parts[1]=='Volumes' and not Path('/Volumes',parts[2]).exists():
        return parts[2]
    drive=Path(path).drive
    if drive and not Path(drive+os.sep).exists(): return drive
    return None

def describe_source(value):
    """Check a recording chosen for captions (picker, drop, Recent, latest or download hand-off)
    and say what is known about it. Raises ValueError with a plain reason."""
    text=str(value or '').strip()
    if not text: raise ValueError('Choose a recording.')
    drive=missing_drive(text)
    if drive: raise ValueError(f'The drive “{drive}” isn’t connected. Connect it and try again, or choose a copy on this Mac.')
    path=Path(text)
    if not path.is_absolute(): raise ValueError('Choose the recording file itself.')
    if not path.exists(): raise ValueError(f'“{path.name}” has been moved or deleted.')
    if path.is_dir(): raise ValueError(f'“{path.name}” is a folder. Choose an audio or video file.')
    if path.suffix.lower() not in MEDIA_SUFFIXES:
        raise ValueError(f'“{path.name}” isn’t an audio or video file. Choose an MP3, M4A, WAV, MP4, MOV or similar.')
    if not os.access(path,os.R_OK): raise ValueError(f'Media Tools can’t read “{path.name}”. Check its permissions.')
    record=record_for(path)
    request=(record or {}).get('request') or {}
    url=request.get('url') if isinstance(request.get('url'),str) else None
    saved=saved_captions(record,path)
    return {'file':str(path),'name':path.name,'title':title_for(record,path),
            'kind':'audio' if path.suffix.lower() in AUDIO_SUFFIXES else 'video',
            'url':url,'site':request.get('site'),'youtube':bool(youtube_id(url)),
            'section':section_of(record),'saved':{k:v for k,v in (saved or {}).items() if k!='file'} or None}

def title_for(record,path):
    return (record or {}).get('title') or Path(path).stem

def section_of(record):
    """Where a saved excerpt starts and ends in the original video, or None for a whole video."""
    if not record: return None
    if isinstance(record.get('section'),dict): return record['section']
    request=record.get('request') or {}
    try:
        start,end,duration=float(request.get('start',0)),float(request['end']),float(request['duration'])
    except (KeyError,TypeError,ValueError): return None
    if start<=0 and end>=duration-.01: return None
    audio=request.get('kind') in ('mp3','m4a','wav','original')
    return {'start':start,'end':end,'exact':bool(audio or request.get('precise'))}

def saved_captions(record,path):
    """Subtitles already saved with this recording: the original YouTube track (full length) when
    there is one, else an SRT beside the file (older downloads: already cut to the saved part)."""
    info=(record or {}).get('captions') or {}
    kind=lambda source:'youtube-uploaded' if source=='uploaded' else 'youtube-auto'
    if isinstance(info.get('raw'),str) and Path(info['raw']).is_file():
        return {'file':info['raw'],'kind':kind(info.get('source')),'language':info.get('language'),'basis':'source'}
    srt=Path(info['srt']) if isinstance(info.get('srt'),str) else Path(path).with_suffix('.srt')
    if not srt.is_file(): return None
    found={'file':str(srt),'kind':'subtitles','language':None,'basis':'saved-media'}
    if info.get('language'):
        found.update(kind=kind(info.get('source')),language=info['language'])
    else:
        try:
            choice,code=track_choice(((record or {}).get('request') or {}).get('subtitle'))
            found.update(kind=kind('uploaded' if choice=='Uploaded' else 'auto'),language=code)
        except ValueError: pass
    return found

def origin_for(record):
    """What the shared transcript says about where the recording came from."""
    if not record: return {}
    request=record.get('request') or {}
    origin={'url':request.get('url'),'video_id':record.get('video_id') or youtube_id(request.get('url')),
            'site':request.get('site'),'source_title':record.get('title')}
    section=section_of(record)
    if section: origin.update(source_in_point=section['start'],in_point_exact=section.get('exact'))
    return {k:v for k,v in origin.items() if v not in (None,'')}

def captions_home(path,record):
    """The recording folder a caption run belongs to. A file in a library Media folder uses that
    recording's folder; any other file stays where it is and gets a folder in the library."""
    path=Path(path)
    if path.parent.name=='Media': return path.parent.parent
    if record and isinstance(record.get('folder'),str) and Path(record['folder']).is_dir(): return Path(record['folder'])
    return destination()/transcript_export.safe_name(title_for(record,path),limit=100)

def youtube_tracks(url):
    """The subtitle tracks YouTube has for a video, read now (or from a recent load)."""
    url=validate_url(url)
    with LOCK:
        saved=INSPECTION_CACHE.get(url)
    if saved and time.monotonic()-saved[0]<=INSPECTION_TTL:
        data=read_info(saved[1])
    else:
        try:
            done=subprocess.run(base()+['--dump-single-json','--skip-download',url],capture_output=True,text=True,
                                timeout=90,env=ENV)
        except subprocess.TimeoutExpired:
            raise ValueError('YouTube took too long to answer. Try again in a moment.') from None
        if done.returncode: raise ValueError(explain(done.stdout+done.stderr))
        data=read_info(done.stdout)
    return subtitle_choices(data)

def words_for(req):
    """Words per caption for a run's SRT: the request's (older pages and rebuilds send one), else 4.
    Since 1.14.0 the Premiere panel chooses the grouping at import, from the full word times in the
    Premiere JSON; a words setting remembered by an earlier version is ignored."""
    value=req.get('words')
    if value is None: value=caption_groups.DEFAULT_WORDS
    return caption_groups.checked_words(value)

def caption_runs(source,record):
    """This recording's finished caption runs, newest first: [(run folder, transcript file)].
    Runs of either naming count (transcript_export.run_files)."""
    folder=captions_home(source,record)/'Captions'
    runs=[]
    if folder.is_dir():
        for item in folder.iterdir():
            match=transcript_export.RUN.match(item.name)
            share=transcript_export.transcript_file(item) if match and item.is_dir() else None
            if share: runs.append((int(match[1]),item,share))
    return [(item,share) for _,item,share in sorted(runs,reverse=True)]

def checked_share(value):
    """A finished run's transcript: <recording>/Captions/Run NNN/ and named as a PREMIERE CAPTIONS or
    SEND FOR SHORTS JSON, new naming or earlier."""
    path=Path(str(value or ''))
    if (not path.is_absolute() or transcript_export.purpose_of(path.name) not in ('premiere','share')
            or not transcript_export.RUN.match(path.parent.name) or path.parent.parent.name!='Captions'):
        raise ValueError('Choose captions you made earlier.')
    if not path.is_file(): raise ValueError('Those captions have been moved or deleted.')
    return path

PREVIEW_CAPTIONS=6
KIND_NAMES={'whisper':'Whisper','youtube-auto':'YouTube automatic subtitles','youtube-uploaded':'YouTube uploaded subtitles'}

def caption_preview(req):
    """How the chosen recording breaks into captions at a word limit, from timings already on this
    Mac: its newest caption run, else the subtitles saved with the download. Nothing is written."""
    source=describe_source(req.get('file')); record=record_for(source['file'])
    words=caption_groups.checked_words(req.get('words',caption_groups.DEFAULT_WORDS))
    lead=checked_lead(req.get('lead',0))
    runs=caption_runs(source['file'],record)
    found=None
    if runs:
        run_folder,share=runs[0]
        doc=json.loads(share.read_text(encoding='utf-8'))
        precision='word' if doc.get('timing_precision')=='word' else 'cue'
        cues=[dict(start=float(c['start']),end=float(c['end']),text=c['text'],
                   **({'words':c['words']} if precision=='word' and c.get('words') else {})) for c in doc.get('cues') or []]
        kind=(doc.get('transcript') or {}).get('kind')
        found={'from':f'{run_folder.name} ({KIND_NAMES.get(kind,"subtitles")})','run':str(share),'cues':cues,
               'precision':precision,'duration':float(doc.get('duration_seconds') or 0)}
    else:
        saved=saved_captions(record,source['file'])
        if saved:
            cues,precision=caption_tracks.read_track(saved['file'])
            duration=float((record or {}).get('duration') or 0) or max(c['end'] for c in cues)
            section=source.get('section')
            in_point=float(section['start']) if section and saved.get('basis')=='source' else 0
            cues=caption_tracks.clip(cues,in_point,in_point+duration)
            found={'from':'the subtitles saved with this download','run':None,'cues':cues,'precision':precision,
                   'duration':duration}
    if not found or not found['cues']:
        return {'available':False,'words':words}
    duration=found['duration'] or max(c['end'] for c in found['cues'])
    planned=caption_groups.plan(found['cues'],found['precision'],words,lead,duration)
    return {'available':True,'words':words,'from':found['from'],'run':found['run'],'precision':found['precision'],
            'split':planned['split'],'over_limit':planned['over_limit'],'count':len(planned['captions']),
            'captions':[{'start':round(c['start'],2),'end':round(c['end'],2),'text':c['text']}
                        for c in planned['captions'][:PREVIEW_CAPTIONS]]}

def rebuild_job(job,req):
    """New captions from a finished run's saved timings, at a new word limit or lead. No transcribing."""
    share=checked_share(req.get('file'))
    lead=checked_lead(req.get('lead',0)); words=words_for(req)
    progress.phase(job,0,99,'Making captions from the saved timings',expected=2)
    run(job,[sys.executable,str(SCRIPTS/'prepare_lyrics.py'),'--rebuild',str(share),'--words',str(words),
             '--lead',f'{lead:g}'],dict(os.environ,PYTHONDONTWRITEBYTECODE='1'))
    if not job.get('result'): raise RuntimeError('Captions finished without a result. Check Details.')
    job.update(stage='Complete',percent=100)

def checked_lead(value):
    try: lead=float(value)
    except (TypeError,ValueError): raise ValueError('Show early by must be a number of seconds.') from None
    if not math.isfinite(lead) or not 0<=lead<=5: raise ValueError('Show early by must be between 0 and 5 seconds.')
    return lead

def clean_staging(max_age=24*3600):
    """Remove leftover working folders from jobs that ended long ago (failed runs, crashes)."""
    staging=STORAGE/'staging'
    if not staging.is_dir(): return
    running={j.get('folder') for j in JOBS.values() if j.get('state')=='running'}
    for item in staging.iterdir():
        try:
            if str(item) not in running and time.time()-item.stat().st_mtime>max_age:
                shutil.rmtree(item,ignore_errors=True) if item.is_dir() else item.unlink()
        except OSError:
            pass

def keep_log(job):
    """A failed job keeps a small text log (last 20 kept) instead of its large working files."""
    logs=STORAGE/'logs'; logs.mkdir(exist_ok=True)
    name=time.strftime('%Y%m%d-%H%M%S')+'-'+str(job.get('kind','job'))+'.txt'
    (logs/name).write_text(f"{job.get('stage','')}\n{job.get('message','')}\n\n{job.get('log','')}")
    for old in sorted(logs.glob('*.txt'))[:-20]: old.unlink(missing_ok=True)

def worker(job,fn,req):
    try:
        fn(job,req)
        job.update(state='done',message=job.get('summary') or ('Saved to your chosen folder' if fn==download else 'Ready'))
    except InterruptedError:
        saved=sum(1 for item in job.get('items',[]) if item.get('state')=='done')
        job.update(state='cancelled',message=f'Cancelled. {saved} saved before you cancelled; nothing unfinished was added to your folder.' if saved
                   else 'Media was saved; remaining work cancelled.' if job.get('file') else 'Cancelled. No unfinished media was added to your folder.')
        folder=job.get('folder')
        if folder and Path(folder).parent==STORAGE/'staging': shutil.rmtree(folder,ignore_errors=True)
    except Exception as e:
        # Downloads explain yt-dlp's errors in plain words; the full output stays in the log.
        job.update(state='error',message=explain(e) if fn in (metadata,download) else str(e))
        try: keep_log(job)
        except OSError: pass
        folder=job.get('folder')
        if folder and Path(folder).parent==STORAGE/'staging': shutil.rmtree(folder,ignore_errors=True)
    finally:
        if job.get('folder'):
            (Path(job['folder'])/'source.info.json').unlink(missing_ok=True)

JOB_KINDS={'metadata':'inspect','download':'download','download_batch':'download-batch','engine_job':'engine','lyrics_job':'lyrics','captions_job':'lyrics','rebuild_job':'lyrics','premiere_job':'lyrics','lyrics_setup_job':'lyrics-setup','update_job':'update'}

def active_job():
    """The running job, so a reloaded page can pick it up again instead of losing track of it."""
    with LOCK:
        for key,job in JOBS.items():
            if job['state']=='running':
                return {'job':key,'kind':job.get('kind'),'request':job.get('request_summary')}
    return {}

WAITING_FOR={'inspect':'the video that is loading','download':'the download','download-batch':'the downloads',
             'engine':'the download engine update','lyrics':'the captions','lyrics-setup':'the captions setup'}
RESTART_RETRY=20  # seconds: if the app didn't quit by then, the swap stood down and a retry is allowed

def restart_for_update(key):
    """Hand a finished update to the swap script, once, and only when nothing else is running.

    Returns {'ok': True} when the swap is launched (the page then quits the app), or
    {'ok': False, 'waiting': what} while a job is still running so the page can try again later."""
    with LOCK:
        job=JOBS.get(key,{})
        script=job.get('swap') if job.get('state')=='done' else None
        if not script: raise ValueError('Run the update first.')
        busy=next((j for k,j in JOBS.items() if k!=key and j.get('state')=='running'),None)
        if busy: return {'ok':False,'waiting':WAITING_FOR.get(busy.get('kind'),'the current job')}
        if time.monotonic()-job.get('restart_at',-RESTART_RETRY)<RESTART_RETRY: return {'ok':True,'already':True}
        job['restart_at']=time.monotonic()
    try: updater.launch_swap(script)
    except Exception:
        job.pop('restart_at',None); raise
    return {'ok':True}

def start_job(fn,req):
    with LOCK:
        if any(j['state']=='running' for j in JOBS.values()): raise ValueError('Wait for the current job or cancel it first.')
        key=uuid.uuid4().hex
        job={'state':'running','message':'Starting…','stage':'Preparing','percent':0.0,'started':time.time(),
             'kind':JOB_KINDS.get(fn.__name__,fn.__name__),
             'request_summary':{**{k:req.get(k) for k in ('title','kind','source','mode') if isinstance(req.get(k),(str,int,float))},
                                **({'links':len(req['urls'])} if isinstance(req.get('urls'),list) else {})}}
        JOBS[key]=job
    threading.Thread(target=worker,args=(job,fn,req),daemon=True).start()
    return {'job':key}

def lyrics_paths():
    try: folder=destination()
    except ValueError: folder=OUTPUT
    return lyrics.paths(ROOT,STORAGE,folder,BUNDLED)

def lyrics_state():
    state=lyrics.status(lyrics_paths(),platform.machine())
    try: records=history_rows()
    except (OSError, ValueError): records=[]
    recent=[]
    for record in records:
        path=record['file']
        if path.lower().endswith(MEDIA_SUFFIXES) and Path(path).is_file():
            recent.append({'file':path,'title':record.get('title') or Path(path).stem,'name':Path(path).name})
        if len(recent)==7: break
    # Use latest download: the newest saved recording that is still there (History lists only
    # finished downloads, so a failed one is never offered).
    return dict(state,recent=recent,latest=recent[0] if recent else None)

def run_folder_args(source,record):
    home=captions_home(source['file'],record)
    args=['--captions-dir',str(home/'Captions'),'--title',source['title'],'--origin',json.dumps(origin_for(record))]
    # The saved file's measured length, when this app saved it; otherwise it is read from the file.
    duration=(record or {}).get('duration')
    if isinstance(duration,(int,float)) and duration>0 and same_file(record['file'],source['file']):
        args+=['--duration',f'{duration:g}']
    return args

def lyrics_job(job,req):
    """Transcribe on this Mac with Original Whisper."""
    source=describe_source(req.get('source')); record=record_for(source['file'])
    lyrics.prepare(job,dict(req,source=source['file'],machine=platform.machine()),run,lyrics_paths(),
                   run_folder_args(source,record)+['--words',str(words_for(req))])

def captions_job(job,req):
    """Captions from subtitles YouTube already has: no speech model needed, so no setup either."""
    source=describe_source(req.get('source')); record=record_for(source['file'])
    lead=checked_lead(req.get('lead',0)); words=words_for(req)
    choice=str(req.get('track') or '')
    staging=STORAGE/'staging'/uuid.uuid4().hex
    staging.mkdir(parents=True,mode=0o700)
    job['folder']=str(staging)
    try:
        progress.phase(job,0,3,'Getting the subtitles',expected=3)
        if choice=='saved':
            saved=saved_captions(record,source['file'])
            if not saved: raise ValueError('The saved subtitles have been moved or deleted. Choose a YouTube track or transcribe on this Mac.')
            track=Path(saved.pop('file')); info=saved
        else:
            if not source['youtube']: raise ValueError('This recording didn’t come from YouTube. Transcribe it on this Mac instead.')
            track,kind,code=fetch_track(job,source['url'],choice,staging/'track')
            info={'kind':'youtube-uploaded' if kind=='Uploaded' else 'youtube-auto','language':code,'basis':'source'}
        if isinstance(req.get('track_name'),str): info['name']=req['track_name'][:80]
        args=[sys.executable,str(SCRIPTS/'prepare_lyrics.py'),source['file'],'--lead',f'{lead:g}',
              '--track',str(track),'--track-info',json.dumps(info),'--words',str(words),*run_folder_args(source,record)]
        env=dict(os.environ,VF_LYRICS_BIN=str(FFMPEG.parent),PYTHONDONTWRITEBYTECODE='1')
        progress.phase(job,3,99,'Writing captions',expected=3)
        run(job,args,env)
        if not job.get('result'): raise RuntimeError('Captions finished without a result. Check Details.')
        job.update(stage='Complete',percent=100)
    finally:
        shutil.rmtree(staging,ignore_errors=True)

# ---- Captions for audio sent from the Premiere panel --------------------------------------------------
# The panel (Transcribe timeline audio) exports the timeline's audio into HANDOFF/<id>/ with a request.json:
# {"from": "premiere", "audio": "timeline.wav", "start": s, "end": s, "title": ..., "words": n}. While this app
# is open, a watcher picks each request up, transcribes the part asked for like Transcribe on this Mac, and
# keeps HANDOFF/<id>/status.json current for the panel: working (stage, percent), waiting (another job is
# running), done (captions: the run's PREMIERE CAPTIONS JSON) or error/cancelled (message).
HANDOFF=STORAGE/'Premiere Handoff'
HANDOFF_JOBS={}          # handoff folder -> the job transcribing it
HANDOFF_KEEP=7*24*3600   # finished handoff folders (the exported audio) are removed after a week
HANDOFF_POLL=2

def handoff_status(folder,**fields):
    folder=Path(folder)
    part=folder/'status.json.part'
    part.write_text(json.dumps({'version':1,'updated':time.time(),**fields},ensure_ascii=False),encoding='utf-8')
    os.replace(part,folder/'status.json')

def read_status(folder):
    try: data=json.loads((Path(folder)/'status.json').read_text(encoding='utf-8'))
    except (OSError,ValueError): return None
    return data if isinstance(data,dict) else None

def handoff_request(folder):
    """The request the Premiere panel left in folder, checked. Raises ValueError with a plain reason."""
    folder=Path(folder)
    try: req=json.loads((folder/'request.json').read_text(encoding='utf-8'))
    except (OSError,ValueError): raise ValueError('The request from Premiere couldn’t be read. Try again from the panel.') from None
    if not isinstance(req,dict) or req.get('from')!='premiere': raise ValueError('This isn’t a request from the Premiere panel.')
    name=req.get('audio')
    if not isinstance(name,str) or not name or Path(name).name!=name: raise ValueError('The request names no audio file.')
    audio=folder/name
    if not audio.is_file(): raise ValueError('The audio Premiere exported is missing. Try again from the panel.')
    try: start,end=float(req.get('start',0)),float(req.get('end'))
    except (TypeError,ValueError): raise ValueError('The request has no usable start and end.') from None
    if not (math.isfinite(start) and math.isfinite(end) and 0<=start<end): raise ValueError('The request has no usable start and end.')
    title=str(req.get('title') or '').strip()[:100] or 'Premiere timeline'
    return {'folder':str(folder),'audio':str(audio),'source':str(audio),'start':start,'end':end,'title':title,
            'mode':'premiere','words':req.get('words')}

def premiere_job(job,req):
    """Captions for audio sent from the Premiere panel: the part asked for is cut from the export, then
    transcribed on this Mac like Transcribe on this Mac. The run is saved in the library under the timeline's
    name, and its times start at the part's start, which the panel places them from."""
    folder=Path(req['folder'])
    # The cut is named after the timeline: its name names the run's library folder. It goes in its own folder,
    # so a timeline called “timeline” can't overwrite the export.
    (folder/'cut').mkdir(exist_ok=True)
    part=folder/'cut'/(transcript_export.safe_name(req['title'],limit=100,fallback='Premiere timeline')+'.wav')
    progress.phase(job,0,2,'Cutting the audio',expected=2)
    run(job,[str(FFMPEG),'-hide_banner','-nostdin','-y','-ss',f'{req["start"]:.4f}','-t',f'{req["end"]-req["start"]:.4f}',
             '-i',req['audio'],'-vn','-ac','1','-ar','16000','-c:a','pcm_s16le',str(part)])
    if not part.is_file(): raise RuntimeError('The audio couldn’t be cut. Check Details.')
    source=describe_source(str(part))
    source['title']=req['title']
    lyrics.prepare(job,{'source':str(part),'machine':platform.machine(),'lead':0},run,lyrics_paths(),
                   run_folder_args(source,None)+['--words',str(words_for(req))])

def handoff_tick():
    """One look at the handoff folder: report on the Premiere jobs, then start the next request, if any."""
    with LOCK: tracked=dict(HANDOFF_JOBS)
    for folder,key in tracked.items():
        job=JOBS.get(key)
        if job and job['state']=='running':
            handoff_status(folder,state='working',stage=job.get('stage') or 'Working',percent=job.get('percent'))
            continue
        with LOCK: HANDOFF_JOBS.pop(folder,None)
        result=(job or {}).get('result') or {}
        captions=(result.get('files') or {}).get('premiere')
        if job and job['state']=='done' and captions:
            handoff_status(folder,state='done',captions=captions,run_folder=result.get('folder'))
        elif job and job['state']=='cancelled':
            handoff_status(folder,state='cancelled',message='Cancelled in Media Downloader.')
        else:
            handoff_status(folder,state='error',message=(job or {}).get('message') or 'Media Downloader stopped without captions.')
    if not HANDOFF.is_dir(): return
    now=time.time()
    for folder in sorted((p for p in HANDOFF.iterdir() if p.is_dir()),key=lambda p:p.name):
        if str(folder) in tracked: continue
        try: age=now-folder.stat().st_mtime
        except OSError: continue
        if age>HANDOFF_KEEP:
            shutil.rmtree(folder,ignore_errors=True); continue
        if not (folder/'request.json').is_file(): continue
        status=read_status(folder)
        if status and status.get('state')!='waiting': continue
        try: req=handoff_request(folder)
        except ValueError as e:
            handoff_status(folder,state='error',message=str(e)); continue
        ready=lyrics.status(lyrics_paths(),platform.machine())
        if ready['state']!='ready':
            handoff_status(folder,state='error',message=f'Media Downloader can’t transcribe yet. {ready["message"]} '
                           'Open its Captions tab to finish the setup, then try again from the panel.')
            continue
        try: key=start_job(premiere_job,req)['job']
        except ValueError:
            handoff_status(folder,state='waiting',message='Media Downloader is busy with another job. This starts when it finishes.')
            return
        with LOCK: HANDOFF_JOBS[str(folder)]=key
        handoff_status(folder,state='working',stage='Starting',percent=0)
        return

def handoff_watcher():
    HANDOFF.mkdir(parents=True,exist_ok=True)
    while True:
        try: handoff_tick()
        except Exception: pass   # one bad folder never stops the watcher
        time.sleep(HANDOFF_POLL)

def lyrics_setup_job(job,req):
    if platform.machine()!='arm64': raise ValueError('Captions need an Apple silicon Mac.')
    lyrics.setup(job,req,run,lyrics_paths(),sys.executable)

def update_job(job,req):
    updater.update(job,req,run,ROOT,STORAGE)

def engine_job(job,req):
    if not ENGINE_LOCK.acquire(timeout=1): raise ValueError('The download engine is already being updated.')
    try:
        result=engine.install(job,STORAGE,VENDOR,sys.executable)
        refresh_engine()
        job['summary']=(f'Download engine updated to {result["version"]}.' if result.get('installed')
                        else f'The download engine is up to date ({result["version"]}).')
    finally:
        ENGINE_LOCK.release()

def weekly_engine_check():
    """Once a week, quietly install a newer download engine. Failures keep the current one."""
    if not engine.due(STORAGE) or not ENGINE_LOCK.acquire(blocking=False): return
    try:
        engine.install({},STORAGE,VENDOR,sys.executable,automatic=True)
        refresh_engine()
    except Exception:
        pass   # recorded in engine.json and shown in Settings
    finally:
        ENGINE_LOCK.release()

def clipboard_links():
    """Supported video links on the clipboard. Only those links are returned, never other text."""
    try: text=subprocess.run(['pbpaste'],capture_output=True,text=True,timeout=2).stdout
    except (OSError,subprocess.TimeoutExpired): return []
    return links_in(text[:20000])

def build_summary():
    info=updater.build_info(ROOT); commit=info.get('commit')
    return {'version':info.get('version'),'commit':commit[:7] if isinstance(commit,str) and commit else None,
            'built':info.get('built'),'bundled':BUNDLED}

DASHBOARD = STORAGE / 'dashboard.json'
DASHBOARD_LOCK = threading.Lock()


def _task_id():
    return uuid.uuid4().hex[:12]


def _write_dashboard(state):
    temp = DASHBOARD.with_suffix('.tmp')
    temp.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
    temp.replace(DASHBOARD)


def _clean_task(item, ids):
    """One local task as stored: {id, title, project, done, due}. Keeps the id it had; gives one to a task
    without (records from before 1.25.0) or with a repeated one, so edits always find the right task."""
    if not isinstance(item, dict):
        raise ValueError('Invalid task.')
    title = item.get('title')
    if not isinstance(title, str) or not title.strip() or len(title) > 100:
        raise ValueError('Enter a title up to 100 characters.')
    done, project = item.get('done', False), item.get('project', '')
    if not isinstance(done, bool) or not isinstance(project, str) or len(project) > 60:
        raise ValueError('Invalid task.')
    due = work_sources.valid_day(item.get('due', ''))
    tid = item.get('id')
    if not isinstance(tid, str) or not re.fullmatch(r'[0-9a-z]{6,32}', tid) or tid in ids:
        tid = _task_id()
        while tid in ids:
            tid = _task_id()
    ids.add(tid)
    return {'id': tid, 'title': title, 'project': project, 'done': done, 'due': due}


def dashboard(change):
    """Store this Mac's planner independently of download preferences and history."""
    with DASHBOARD_LOCK:
        state = json.loads(DASHBOARD.read_text(encoding='utf-8')) if DASHBOARD.exists() else {
            'revision': 0, 'tasks': [], 'services': []
        }
        if not change:
            # Older planners get task ids and an empty due date once, without a new revision.
            tasks = state.get('tasks', [])
            if any(not isinstance(t, dict) or 'id' not in t or 'due' not in t for t in tasks):
                ids = set()
                try:
                    state['tasks'] = [_clean_task(t, ids) for t in tasks]
                    _write_dashboard(state)
                except ValueError:
                    pass   # left as it was; the next valid save replaces it
            return state
        if change.get('revision') != state['revision']:
            raise ValueError('The planner changed in another window. Reload before editing.')
        name = change.get('displayName', '')
        if not isinstance(name, str) or len(name) > 40:
            raise ValueError('Enter a name up to 40 characters.')
        state['displayName'] = name.strip()
        # Stars are a local preference on a source's stable key, never a copy of the task.
        stars = change.get('stars', state.get('stars', []))
        if (not isinstance(stars, list) or len(stars) > 1000
                or not all(isinstance(k, str) and 0 < len(k) <= 200 for k in stars)):
            raise ValueError('Invalid starred tasks.')
        state['stars'] = list(dict.fromkeys(stars))
        # The person's own "My tasks in Chaser" link: configured on this Mac, never in the repository.
        link = change.get('chaserLink', state.get('chaserLink', ''))
        if not isinstance(link, str) or len(link) > 300 or (link and not re.fullmatch(r'https://[^\s/]+\.[^\s/]+(/\S*)?', link)):
            raise ValueError('Paste the full https:// link to your tasks in Chaser, or leave it empty.')
        state['chaserLink'] = link
        for key in ('tasks', 'services'):
            items = change[key]
            if not isinstance(items, list) or len(items) > 500:
                raise ValueError('Planner limit reached. Remove some old items.')
            for item in (items if key == 'services' else []):
                title = item['title']
                if not isinstance(title, str) or not title.strip() or len(title) > 100:
                    raise ValueError('Enter a title up to 100 characters.')
                if key == 'tasks':
                    continue   # checked by _clean_task below
                else:
                    time.strptime(item['when'], '%Y-%m-%dT%H:%M')
                    checks = item['checks']
                    if len(checks) != 5 or not isinstance(checks, list) or not all(isinstance(v, bool) for v in checks):
                        raise ValueError('Invalid service checklist.')
            if key == 'tasks':
                ids = set()
                items = [_clean_task(item, ids) for item in items]
            state[key] = items
        state['revision'] += 1
        _write_dashboard(state)
        return state


def dashboard_reply(state):
    """The planner as the page gets it: the stored state plus this person's work from outside sources (none
    connected yet) and each source's state. Neither is ever saved into dashboard.json."""
    return {**state, 'remote': work_sources.remote_items(), 'sources': work_sources.status()}


class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,status,data):
        body=json.dumps(data).encode(); self.send_response(status); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        p=urlparse(self.path)
        if p.path=='/' and parse_qs(p.query).get('token')==[TOKEN]:
            try:
                # A damaged History (bad JSON, a null or other non-list root) must never keep the window from opening.
                recent = history_rows()[:7]
            except (OSError, ValueError):
                recent = []
            # JSON stays inert inside the script element, including user-controlled media titles.
            saved = client_preferences()
            initial = json.dumps({'preferences':saved,'history':recent,'build':build_summary()}).replace('<','\\u003c')
            body = (ROOT/'index.html').read_text() \
                .replace('__ACCENT_HUE__',str(saved['accent_hue'])) \
                .replace('__GREY_HUE__',str(saved['grey_hue'])) \
                .replace('__LIGHTNESS__',str(saved['lightness'])) \
                .replace('__BOOTSTRAP__',initial).encode()
            self.send_response(200)
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','origin')
            self.send_header('Content-Length',str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif p.path.startswith('/assets/') and p.path[8:] in ASSET_TYPES:
            name = p.path[8:]
            body = (ROOT/'assets'/name).read_bytes()
            self.send_response(200)
            self.send_header('Content-Type',ASSET_TYPES[name])
            self.send_header('Content-Length',str(len(body)))
            self.send_header('X-Content-Type-Options','nosniff')
            self.end_headers()
            self.wfile.write(body)
        elif p.path=='/preferences' and self.headers.get('X-Token')==TOKEN:
            self.reply(200,client_preferences())
        elif p.path=='/history' and self.headers.get('X-Token')==TOKEN:
            try:
                records=history_rows()
                # Each row says whether its file is still there, so History can say so in place.
                self.reply(200,[dict(r,missing=not Path(r['file']).exists()) for r in records])
            except (OSError, ValueError): self.reply(500,{'error':'History could not be read. It will start again with your next download; the old file is kept.'})
        elif p.path=='/lyrics/status' and self.headers.get('X-Token')==TOKEN:
            self.reply(200,lyrics_state())
        elif p.path=='/engine' and self.headers.get('X-Token')==TOKEN:
            self.reply(200,engine.status(STORAGE,VENDOR))
        elif p.path=='/clipboard' and self.headers.get('X-Token')==TOKEN:
            self.reply(200,{'links':clipboard_links()})
        elif p.path=='/active' and self.headers.get('X-Token')==TOKEN:
            self.reply(200,active_job())
        elif p.path=='/job' and self.headers.get('X-Token')==TOKEN:
            with LOCK:
                job=JOBS.get(parse_qs(p.query).get('id',[''])[0],{})
                hidden=('proc','totals','received','selected_source','download_started_at','swap','restart_at','after_transfer','media_duration','request_summary','scale')
                self.reply(200,progress.public({k:v for k,v in job.items() if k not in hidden}) if job else {})
        else: self.reply(403,{'error':'Open the app using its launcher.'})
    def do_POST(self):
        if self.headers.get('X-Token')!=TOKEN: return self.reply(403,{'error':'Not authorized'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            limit = 1000000 if self.path == '/dashboard' else 20000
            if not 0<size<limit: raise ValueError('Invalid request')
            req=json.loads(self.rfile.read(size))
            if self.path == '/dashboard':
                result = dashboard_reply(dashboard(req))
            elif self.path == '/dashboard/chaser':
                result = work_sources.chaser(req)
            elif self.path == '/dashboard/destination':
                folder = destination()
                if not folder.is_dir():
                    raise ValueError('Download folder unavailable. Choose a folder in Download.')
                subprocess.run(['open', str(folder.resolve())], check=True)
                result = {'ok': True}
            elif self.path=='/preferences':
                result=save_preferences(req)
            elif self.path=='/frame': result=preview_frame(req)
            elif self.path=='/inspect': result=start_job(metadata,req)
            elif self.path=='/download': result=start_job(download,req)
            elif self.path=='/download-batch': result=start_job(download_batch,req)
            elif self.path=='/engine/check': result=engine.check(STORAGE,VENDOR)
            elif self.path=='/engine/update': result=start_job(engine_job,req)
            elif self.path=='/engine/rollback':
                with ENGINE_LOCK:
                    result=engine.rollback(STORAGE,VENDOR); refresh_engine()
            elif self.path=='/lyrics': result=start_job(lyrics_job,req)
            elif self.path=='/lyrics/captions': result=start_job(captions_job,req)
            elif self.path=='/lyrics/source': result=describe_source(req.get('file'))
            elif self.path=='/lyrics/preview': result=caption_preview(req)
            elif self.path=='/lyrics/rebuild': result=start_job(rebuild_job,req)
            elif self.path=='/lyrics/tracks':
                source=describe_source(req.get('file'))
                if not source['youtube']: raise ValueError('This recording didn’t come from YouTube.')
                result={'tracks':youtube_tracks(source['url'])}
            elif self.path=='/lyrics/setup': result=start_job(lyrics_setup_job,req)
            elif self.path=='/update/check': result=updater.check(ROOT,storage=STORAGE)
            elif self.path=='/update': result=start_job(update_job,req)
            elif self.path=='/update/restart': result=restart_for_update(req.get('job'))
            elif self.path=='/cancel':
                with LOCK:
                    job=JOBS.get(req.get('job'))
                    # A retained finished job (done, cancelled or error) is left exactly as it is.
                    if job is None or job.get('state')!='running': raise ValueError('That job has already finished.')
                    job['cancel']=True; proc=job.get('proc')
                    if proc and proc.poll() is None:
                        try: os.killpg(proc.pid,signal.SIGTERM)
                        except ProcessLookupError: pass   # it ended on its own just now
                result={'ok':True}
            elif self.path=='/folder':
                try: records=history_rows()
                except (OSError,ValueError): records=[]
                path=req.get('file') or JOBS.get(req.get('job'),{}).get('file')
                made=lambda j: path==j.get('file') or path in (((j.get('result') or {}).get('files') or {}).values())
                if not path or not (any(r['file']==path for r in records) or any(made(j) for j in JOBS.values())): raise ValueError('Choose a completed download.')
                if not Path(path).exists(): raise ValueError('This file has been moved or deleted.')
                subprocess.run(['open','-R',path],check=True); result={'ok':True}
            elif self.path=='/open-folder':
                # Only a folder a finished job produced (a lyrics result), never an arbitrary path.
                path=req.get('folder')
                if not path or not any(path in ((j.get('result') or {}).get('folder'),(j.get('result') or {}).get('recording_folder')) for j in JOBS.values()): raise ValueError('Choose a finished result.')
                if not Path(path).is_dir(): raise ValueError('This folder has been moved or deleted.')
                subprocess.run(['open',path],check=True); result={'ok':True}
            else: raise ValueError('Unknown request')
            self.reply(200,result)
        except Exception as e: self.reply(400,{'error':str(e)})

def stop_app(*_):
    with LOCK:
        for job in JOBS.values():
            proc=job.get('proc')
            if proc and proc.poll() is None:
                job['cancel']=True
                try: os.killpg(proc.pid,signal.SIGTERM)
                except ProcessLookupError: pass
    raise SystemExit(0)

if __name__=='__main__':
    signal.signal(signal.SIGTERM,stop_app)
    signal.signal(signal.SIGHUP,stop_app)
    signal.signal(signal.SIGINT,stop_app)
    try: clean_staging()
    except OSError: pass
    threading.Thread(target=weekly_engine_check,daemon=True).start()
    threading.Thread(target=handoff_watcher,daemon=True).start()
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    url=f'http://127.0.0.1:{server.server_port}/?token={TOKEN}'
    print(url,flush=True)
    if '--no-browser' not in sys.argv: webbrowser.open(url)
    server.serve_forever()
