import unittest,tempfile
from pathlib import Path
from server import media_args,trim_srt,validate_url,selection
class DownloadTests(unittest.TestCase):
 def req(self,**kw):return dict(url='https://youtube.com/watch?v=test',start=10,end=20,duration=60,kind='mp4',quality='1080',**kw)
 def test_video_best_audio_and_trim(self):
  a=media_args(self.req(),Path('/tmp/example'));self.assertIn('bestvideo[height<=1080]+bestaudio/best[height<=1080]',a);self.assertIn('*10.000-20.000',a);self.assertNotIn('--force-keyframes-at-cuts',a)
 def test_precise(self):self.assertIn('--force-keyframes-at-cuts',media_args(self.req(precise=True),Path('/tmp')))
 def test_full_mp3(self):
  r=self.req();r.update(start=0,end=60,kind='mp3',quality='320');a=media_args(r,Path('/tmp'));self.assertNotIn('--download-sections',a);self.assertIn('320K',a)
 def test_bad_ranges(self):
  for x in [float('nan'),-1,20,70]:
   r=self.req();r['start']=x
   with self.assertRaises(ValueError):selection(r)
 def test_url_restriction(self):
  for s in ['file:///etc/passwd','https://youtube.com.evil.test/x','https://user@youtube.com/x','http://localhost']:
   with self.assertRaises(ValueError):validate_url(s)
 def test_caption_trim(self):
  text='1\n00:00:08,000 --> 00:00:12,000\nBefore and inside\n\n2\n00:00:19,000 --> 00:00:22,000\nEnd overlap\n\n3\n00:00:25,000 --> 00:00:26,000\nOutside\n'
  out=trim_srt(text,10,20);self.assertIn('00:00:00,000 --> 00:00:02,000',out);self.assertIn('00:00:09,000 --> 00:00:10,000',out);self.assertNotIn('Outside',out)
if __name__=='__main__':unittest.main()
