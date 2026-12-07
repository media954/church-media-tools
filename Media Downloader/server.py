#!/usr/bin/env python3
"""Local single-user media downloader. No remote UI access or shell interpolation."""
import json, os, re, secrets, signal, subprocess, sys, threading, time, uuid, webbrowser, shutil, base64, math, platform
from pathlib import Path
import lyrics, updater, progress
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
ENV=dict(os.environ, PYTHONPATH=str(RUNTIME/'vendor'))
# Inside Media Tools.app the server lives at Contents/Resources/tool.
BUNDLED = ROOT.name == 'tool' and ROOT.parent.name == 'Resources'
MEDIA_SUFFIXES = ('.mp4','.mov','.mkv','.mp3','.m4a','.wav','.aac','.flac','.ogg','.opus','.webm')

def preferences():
    try: return json.loads(PREFERENCES.read_text())
    except (OSError, ValueError): return {}

def client_preferences():
    saved = preferences()
    return dict(saved, destination=saved.get('destination',str(OUTPUT)))

def history_records():
    try:
        return json.loads(HISTORY.read_text())
    except FileNotFoundError:
        return []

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
        data.pop('appearance',None)  # left over from the old appearance settings
        temp=PREFERENCES.with_suffix('.tmp');temp.write_text(json.dumps(data));temp.replace(PREFERENCES)
    return data

def destination():
    path=Path(preferences().get('destination',str(OUTPUT)))
    if not path.is_dir():
        if path==OUTPUT: path.mkdir(parents=True,exist_ok=True)
        else: raise ValueError('Your chosen download folder is unavailable. Choose another folder.')
    return path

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

def base():
    return [sys.executable,'-m','yt_dlp','--ignore-config','--no-playlist','--no-colors','--newline','--socket-timeout','30','--retries','3','--concurrent-fragments','4','--extractor-args','youtube:skip=translated_subs','--progress-template','download:VFPROGRESS %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s','--progress-delta','0.3','--ffmpeg-location',str(FFMPEG),'--js-runtimes','node:'+str(NODE)]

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
                        if isinstance(result.get('srt'),str): job['file']=result['srt']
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
            if not line.startswith(('{', 'VFSOURCE ', 'VFRESULT ')): job['log']=(job.get('log','')+line)[-12000:]
    proc.stdout.close()
    code=proc.wait()
    with LOCK: job.pop('proc',None)
    if job.get('cancel'): raise InterruptedError('Cancelled')
    if code: raise RuntimeError(''.join(lines)[-2000:] or 'Download failed. Try loading the link again.')
    return ''.join(lines)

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
    raw = run(job, base()+['--dump-single-json','--skip-download',url])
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
    langs=[]
    for source, kind in [('subtitles','Uploaded'),('automatic_captions','YouTube auto-captions')]:
        for code, tracks in data.get(source,{}).items():
            tracks=[t for t in tracks if 'tlang' not in parse_qs(urlparse(t.get('url','')).query)]
            if code=='live_chat' or not tracks: continue
            if source=='automatic_captions' and code+'-orig' in data.get(source,{}): continue
            langs.append({'value':kind+'|'+code,'label':f'{tracks[0].get("name",code)} — {kind}'})
    langs.sort(key=lambda x:(not x['value'].split('|')[1].startswith('en'),x['label']))
    job['result']={'site':data.get('extractor_key',''),'thumbnail':data.get('thumbnail'),'id':data['id'],'url':request['url'],'title':data.get('title','Video'),'duration':data['duration'], 'heights':sorted({f['height'] for f in data.get('formats',[]) if f.get('height') and f.get('vcodec','none')!='none'},reverse=True),'subtitles':langs}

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
            progress.phase(job, job.get('percent') or 8, 92, 'Refreshing source', expected=30)
            source = read_info(run(job,inspect+[url]))
            direct_cut(job,req,folder,source)
    else:
        # yt-dlp refreshes the validated webpage URL if cached metadata fails to download.
        command = media_args(req,folder)[:-1]
        # Limit the emitted metadata to the selected format's codec, title and size.
        report = 'before_dl:VFSOURCE %(.{title,acodec,format_id,filesize,filesize_approx})j'
        parts = 'before_dl:VFPARTS %(requested_formats.:.{format_id,filesize,filesize_approx,tbr})j'
        job.update(process_duration=end-start)
        # The transfer is measured. What follows (joining video and audio, converting) is not, so it
        # gets a time estimate from the media length: about a second per minute, more for MP3/WAV.
        length = end-start
        after = (max(3, length/60) if not audio_only else max(3, length/25))
        transfer_end = 55 if kind == 'mov' else 88
        job['after_transfer'] = (transfer_end, transfer_end+5 if kind == 'mov' else 95, after)
        progress.phase(job, 2, transfer_end, 'Starting transfer')
        try:
            run(job,command+['--print',report,'--print',parts,'--no-simulate','--progress']+source_input)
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
        progress.phase(job,60,95,'Converting to ProRes')
        run(job,[str(FFMPEG),'-nostdin','-n','-i',str(final),*prores_options(),'-progress','pipe:1',str(converted)])
        final = converted
    progress.phase(job,95,96,'Checking the file',expected=1)
    probe=json.loads(run(job,[str(RUNTIME/'bin'/'ffprobe'),'-v','error','-show_format','-show_streams','-of','json',str(final)]))
    if float(probe.get('format',{}).get('duration',0))<=0 or not probe.get('streams'): raise RuntimeError('The output could not be verified.')
    if kind in ('mp4','mov','mkv') and not any(x.get('codec_type')=='video' for x in probe['streams']): raise RuntimeError('The output has no video stream.')
    if (audio_only or expect_audio) and not any(x.get('codec_type')=='audio' for x in probe['streams']):
        raise RuntimeError('The output is missing its audio stream. Try loading the source again.')
    title=re.sub(r'[/\x00-\x1f:]','_',str(req.get('title','Video'))).strip().strip('.') or 'Video'
    while len(title.encode())>210: title=title[:-1]
    output.mkdir(exist_ok=True)
    progress.phase(job,96,98,'Saving')
    target=publish_file(job,final,output,title,with_captions=bool(req.get('subtitle')))
    job['file']=str(target)
    # The file is in your folder now: record it straight away, so cancelling captions or a
    # problem with History can't leave a real file unlisted or reported as a failure.
    warnings=[]
    try:
        add_history({'file':str(target),'title':req.get('title'),'date':time.strftime('%Y-%m-%d %H:%M'),'request':req})
    except OSError as error:
        warnings.append(f'Saved, but it could not be added to History: {error}')
    progress.phase(job,98,99.9,'Finishing',expected=4 if req.get('subtitle') else 1)

    actual=float(probe['format']['duration'])
    if (start>0 or end<duration-.01) and abs(actual-(end-start))>0.5:
        warnings.append(f'Fast cut is {actual:.1f}s instead of {end-start:.1f}s due to keyframes. Choose Precise cut for exact boundaries.')
    sub=req.get('subtitle','')
    if sub:
        try:
            kind,code=sub.split('|',1)
            if kind not in ('Uploaded','YouTube auto-captions') or not re.fullmatch(r'[\w.-]+',code): raise ValueError('Invalid caption selection')
            subdir=folder/'YouTube subtitles'; subdir.mkdir()
            run(job,base()+['--skip-download','--write-subs' if kind=='Uploaded' else '--write-auto-subs','--sub-langs','^'+re.escape(code)+'$','--sub-format','srt/vtt/best','--convert-subs','srt','-o',str(subdir/'%(title).150B.%(ext)s'),req['url']])
            files=list(subdir.glob('*.srt'))
            if not files: warnings.append('YouTube did not return subtitles. The media download succeeded.')
            start,end,duration,_,_=selection(req)
            if start>0 or end<duration-.01:
                for file in files:
                    target.with_suffix('.srt').write_text(trim_srt(file.read_text(),start,end))
            else:
                for file in files: shutil.copyfile(file,target.with_suffix('.srt'))
        except InterruptedError: raise
        except Exception as e: warnings.append('Media saved, but subtitles failed: '+str(e))
    (folder/'Download details.json').write_text(json.dumps({**req,'warnings':warnings},indent=2))
    job['result']={'file':str(target),'warnings':warnings}
    shutil.rmtree(folder)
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
            name=f'VF - {title}'+(f' ({n})' if n>1 else '')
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
        job.update(state='done',message='Saved to your chosen folder' if fn==download else 'Ready')
    except InterruptedError:
        job.update(state='cancelled',message='Media was saved; remaining work cancelled.' if job.get('file') else 'Cancelled. No unfinished media was added to your folder.')
        folder=job.get('folder')
        if folder and Path(folder).parent==STORAGE/'staging': shutil.rmtree(folder,ignore_errors=True)
    except Exception as e:
        job.update(state='error',message=str(e))
        try: keep_log(job)
        except OSError: pass
        folder=job.get('folder')
        if folder and Path(folder).parent==STORAGE/'staging': shutil.rmtree(folder,ignore_errors=True)
    finally:
        if job.get('folder'):
            (Path(job['folder'])/'source.info.json').unlink(missing_ok=True)

JOB_KINDS={'metadata':'inspect','download':'download','lyrics_job':'lyrics','lyrics_setup_job':'lyrics-setup','update_job':'update'}

def active_job():
    """The running job, so a reloaded page can pick it up again instead of losing track of it."""
    with LOCK:
        for key,job in JOBS.items():
            if job['state']=='running':
                return {'job':key,'kind':job.get('kind'),'request':job.get('request_summary')}
    return {}

def start_job(fn,req):
    with LOCK:
        if any(j['state']=='running' for j in JOBS.values()): raise ValueError('Wait for the current job or cancel it first.')
        key=uuid.uuid4().hex
        job={'state':'running','message':'Starting…','stage':'Preparing','percent':0.0,'started':time.time(),
             'kind':JOB_KINDS.get(fn.__name__,fn.__name__),
             'request_summary':{k:req.get(k) for k in ('title','kind','source','mode') if isinstance(req.get(k),(str,int,float))}}
        JOBS[key]=job
    threading.Thread(target=worker,args=(job,fn,req),daemon=True).start()
    return {'job':key}

def lyrics_paths():
    try: folder=destination()
    except ValueError: folder=OUTPUT
    return lyrics.paths(ROOT,STORAGE,folder,BUNDLED)

def lyrics_state():
    state=lyrics.status(lyrics_paths(),platform.machine())
    try: records=history_records()
    except (OSError, ValueError): records=[]
    recent=[]
    for record in records if isinstance(records,list) else []:
        if not isinstance(record,dict): continue
        path=record.get('file')
        if isinstance(path,str) and path.lower().endswith(MEDIA_SUFFIXES) and Path(path).is_file():
            recent.append({'file':path,'title':record.get('title') or Path(path).stem})
        if len(recent)==7: break
    return dict(state,recent=recent)

def lyrics_job(job,req):
    lyrics.prepare(job,dict(req,machine=platform.machine()),run,lyrics_paths())

def lyrics_setup_job(job,req):
    if platform.machine()!='arm64': raise ValueError('Prepare Lyrics needs an Apple silicon Mac.')
    lyrics.setup(job,req,run,lyrics_paths(),sys.executable)

def update_job(job,req):
    updater.update(job,req,run,ROOT,STORAGE)

def build_summary():
    info=updater.build_info(ROOT); commit=info.get('commit')
    return {'commit':commit[:7] if isinstance(commit,str) and commit else None,
            'built':info.get('built'),'bundled':BUNDLED}

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self,status,data):
        body=json.dumps(data).encode(); self.send_response(status); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(body))); self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        p=urlparse(self.path)
        if p.path=='/' and parse_qs(p.query).get('token')==[TOKEN]:
            try:
                recent = history_records()[:7]
            except (OSError, ValueError):
                recent = []
            # JSON stays inert inside the script element, including user-controlled media titles.
            initial = json.dumps({'preferences':client_preferences(),'history':recent,'build':build_summary()}).replace('<','\\u003c')
            body = (ROOT/'index.html').read_text().replace('__BOOTSTRAP__',initial).encode()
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
                records=[r for r in history_records() if isinstance(r,dict) and isinstance(r.get('file'),str)]
                # Each row says whether its file is still there, so History can say so in place.
                self.reply(200,[dict(r,missing=not Path(r['file']).exists()) for r in records])
            except (OSError, ValueError): self.reply(500,{'error':'History could not be read. It will start again with your next download; the old file is kept.'})
        elif p.path=='/lyrics/status' and self.headers.get('X-Token')==TOKEN:
            self.reply(200,lyrics_state())
        elif p.path=='/active' and self.headers.get('X-Token')==TOKEN:
            self.reply(200,active_job())
        elif p.path=='/job' and self.headers.get('X-Token')==TOKEN:
            with LOCK:
                job=JOBS.get(parse_qs(p.query).get('id',[''])[0],{})
                hidden=('proc','totals','received','selected_source','download_started_at','swap','after_transfer','media_duration','request_summary')
                self.reply(200,progress.public({k:v for k,v in job.items() if k not in hidden}) if job else {})
        else: self.reply(403,{'error':'Open the app using its launcher.'})
    def do_POST(self):
        if self.headers.get('X-Token')!=TOKEN: return self.reply(403,{'error':'Not authorized'})
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<20000: raise ValueError('Invalid request')
            req=json.loads(self.rfile.read(size))
            if self.path=='/preferences':
                result=save_preferences(req)
            elif self.path=='/frame': result=preview_frame(req)
            elif self.path=='/inspect': result=start_job(metadata,req)
            elif self.path=='/download': result=start_job(download,req)
            elif self.path=='/lyrics': result=start_job(lyrics_job,req)
            elif self.path=='/lyrics/setup': result=start_job(lyrics_setup_job,req)
            elif self.path=='/update/check': result=updater.check(ROOT,storage=STORAGE)
            elif self.path=='/update': result=start_job(update_job,req)
            elif self.path=='/update/restart':
                with LOCK:
                    job=JOBS.get(req.get('job'),{})
                    script=job.get('swap') if job.get('state')=='done' else None
                if not script: raise ValueError('Run the update first.')
                updater.launch_swap(script); result={'ok':True}
            elif self.path=='/lyrics/scripts':
                script=lyrics_paths()['scripts']/'Import Editable Lyrics.jsx'
                if not script.is_file(): raise ValueError('The After Effects scripts are missing from this copy of the app.')
                subprocess.run(['open','-R',str(script)],check=True); result={'ok':True}
            elif self.path=='/cancel':
                with LOCK:
                    job=JOBS[req['job']]; job['cancel']=True; proc=job.get('proc')
                    if proc and proc.poll() is None: os.killpg(proc.pid,signal.SIGTERM)
                result={'ok':True}
            elif self.path=='/folder':
                try: records=history_records()
                except ValueError: records=[]
                path=req.get('file') or JOBS.get(req.get('job'),{}).get('file')
                if not path or not (any(isinstance(r,dict) and r.get('file')==path for r in records) or any(j.get('file')==path for j in JOBS.values())): raise ValueError('Choose a completed download.')
                if not Path(path).exists(): raise ValueError('This file has been moved or deleted.')
                subprocess.run(['open','-R',path],check=True); result={'ok':True}
            elif self.path=='/open-folder':
                # Only a folder a finished job produced (a lyrics result), never an arbitrary path.
                path=req.get('folder')
                if not path or not any((j.get('result') or {}).get('folder')==path for j in JOBS.values()): raise ValueError('Choose a finished result.')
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
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    url=f'http://127.0.0.1:{server.server_port}/?token={TOKEN}'
    print(url,flush=True)
    if '--no-browser' not in sys.argv: webbrowser.open(url)
    server.serve_forever()
