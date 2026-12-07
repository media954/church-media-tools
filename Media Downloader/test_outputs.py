"""Offline integration checks: real FFmpeg outputs, simulated remote metadata."""
import json, os, tempfile, unittest, shutil
from pathlib import Path
from unittest.mock import patch
import server

class OutputTests(unittest.TestCase):
 @classmethod
 def setUpClass(cls):
  cls.temp=tempfile.TemporaryDirectory();cls.root=Path(cls.temp.name)
  cls.source=cls.root/'source.mp4'
  server.run({},[str(server.FFMPEG),'-v','error','-f','lavfi','-i','testsrc2=size=160x90:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t','4','-c:v','libx264','-g','90','-c:a','aac',str(cls.source)])
 @classmethod
 def tearDownClass(cls):cls.temp.cleanup()
 def setUp(self):
  self.dir=self.root/self._testMethodName;self.dir.mkdir();self.storage=self.dir/'storage';self.storage.mkdir()
  self.patches=[patch.object(server,'PREFERENCES',self.storage/'preferences.json'),patch.object(server,'STORAGE',self.storage),patch.object(server,'OUTPUT',self.dir/'downloads'),patch.object(server,'HISTORY',self.storage/'history.json')]
  for p in self.patches:p.start()
  self.real_run=server.run
 def tearDown(self):
  for p in reversed(self.patches):p.stop()
 def run_local(self,job,args):
  if '--dump-single-json' in args:
   return json.dumps({'title':'Integration test','url':str(self.source),'ext':'mp4','vcodec':'h264','acodec':'aac','duration':4,'format_id':'fixture'})
  if '-m' in args and 'yt_dlp' in args:
   template=Path(args[args.index('-o')+1]);shutil.copyfile(self.source,template.parent/'media.mp4');return ''
  # HTTP-only input headers aren't applicable to our local fixture.
  args=list(args)
  while '-headers' in args:
   i=args.index('-headers');del args[i:i+2]
  return self.real_run(job,args)
 def request(self,kind='mp4',**kw):return dict(url='https://youtube.com/watch?v=fixture',start=.7,end=2.2,duration=4,kind=kind,quality='320' if kind=='mp3' else 'best',precise=True,subtitle='',**kw)
 def download(self,req,job=None):
  job={} if job is None else job
  with patch.object(server,'run',side_effect=self.run_local):server.download(job,req)
  return job
 def test_formats_and_precise_durations(self):
  for kind in ['mp4','mov','mkv','mp3','m4a','wav','original']:
   with self.subTest(kind=kind):
    job=self.download(self.request(kind));path=Path(job['file']);self.assertTrue(path.is_file())
    data=json.loads(self.real_run({},[str(server.RUNTIME/'bin/ffprobe'),'-v','error','-show_streams','-show_format','-of','json',str(path)]))
    self.assertLess(abs(float(data['format']['duration'])-1.5),.15)
    streams=data['streams'];self.assertTrue(any(x['codec_type']=='audio' for x in streams))
    if kind=='mov':self.assertEqual(next(x for x in streams if x['codec_type']=='video')['codec_name'],'prores')
    if kind=='mp3':self.assertEqual(streams[0]['codec_name'],'mp3')
    self.assertFalse(any((self.storage/'staging').iterdir()))
 def test_full_video_and_duplicate_names(self):
  req=self.request();req.update(start=0,end=4)
  a=self.download(req);b=self.download(req)
  self.assertNotEqual(a['file'],b['file']);self.assertTrue(Path(a['file']).exists());self.assertIn('(2)',b['file'])
  self.assertEqual(len(json.loads(server.HISTORY.read_text())),2)
 def test_legacy_mp4_compatibility_flag_does_not_reencode(self):
  req=self.request(compatible=True)
  req.update(start=0,end=4)
  job=self.download(req)
  self.assertEqual(Path(job['file']).read_bytes(),self.source.read_bytes())
  saved=json.loads(server.HISTORY.read_text())[0]['request']
  self.assertNotIn('compatible',saved)

 def test_folder_and_preferences(self):
  server.save_preferences({'destination':str(self.dir)})
  server.save_preferences({'kind':'mov'})
  self.assertEqual(server.destination(),self.dir.resolve())
  self.assertEqual(server.preferences()['kind'],'mov')
  result=self.download(self.request())
  self.assertEqual(Path(result['file']).parent,self.dir.resolve())
  with self.assertRaises(ValueError):server.save_preferences({'destination':str(self.dir/'missing')})
 def test_appearance_preferences(self):
  theme={'glass':100,'tintAmount':40,'tint':'#aabbcc','accent':'#000000','buttons':'glass'}
  server.save_preferences({'kind':'mov','appearance':theme})
  server.save_preferences({'destination':str(self.dir)})
  self.assertEqual(server.preferences()['appearance'],theme)
  for bad in [{'glass':float('nan')},{'tint':'red'},{'buttons':'other'},{'glass':101}]:
   with self.assertRaises(ValueError):server.save_preferences({'appearance':bad})
  self.assertEqual(server.preferences()['appearance'],theme)
 def test_editor_roundtrip(self):
  theme={'theme':'editor','background':'#101010','backgroundEnd':'#ffffff','panel':'#202020','panelEnd':'#000000','brightness':140,'backgroundGradient':True,'panelGradient':False,'panelStrength':70,'angle':120,'edge':30,'timeline':'#22aaff','panelFinish':'shine','tabFinish':'flat','shine':70}
  server.save_preferences({'appearance':theme})
  saved=server.preferences()['appearance']
  for key,value in theme.items():self.assertEqual(saved[key],value)
  for bad in [{'brightness':201},{'background':'bad'},{'panelGradient':'yes'},{'timeline':'oops'},{'panelFinish':'bad'},{'shine':101}]:
   with self.assertRaises(ValueError):server.save_preferences({'appearance':dict(theme,**bad)})
  self.assertEqual(server.preferences()['appearance'],saved)
 def test_silent_frame(self):
  import time
  url='https://youtube.com/watch?v=fixture'
  server.PREVIEW_SOURCES[url]={'loaded':time.time(),'duration':4,'format':{'url':str(self.source)}}
  server.FRAME_CACHE.clear()
  result=server.preview_frame({'url':url,'time':1})
  self.assertTrue(result['image'].startswith('data:image/jpeg;base64,/9j/'))
  self.assertEqual(result,server.preview_frame({'url':url,'time':1}))
  with self.assertRaises(ValueError):server.preview_frame({'url':url,'time':float('nan')})
 def test_cancel_does_not_publish(self):
  with self.assertRaises(InterruptedError):self.download(self.request(),{'cancel':True})
  self.assertEqual(list(server.OUTPUT.glob('VF*')),[])

if __name__=='__main__':unittest.main()
