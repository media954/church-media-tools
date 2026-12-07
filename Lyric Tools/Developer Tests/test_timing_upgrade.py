import unittest,sys,json,tempfile
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from timing_refine import ctc_path,validate_candidate
from prepare_lyrics import split_words,group_transcript,write_outputs
class TimingTests(unittest.TestCase):
 def test_repeated_ctc_letters(self):
  # Blank separates repeated A; both occurrences must survive.
  probs=np.full((7,3),.001)
  for t,c in enumerate([0,1,1,0,1,2,0]):probs[t,c]=.998
  path=ctc_path(np.log(probs),[1,1,2]);self.assertLess(max(path[0]),min(path[1]));self.assertEqual(path[2],[5])
 def test_impossible_alignment(self):
  with self.assertRaises(ValueError):ctc_path(np.log(np.full((1,3),1/3)),[1,1])
 def test_guards(self):
  old=[{'word':' Yes','start':2.,'end':3.}];new=[dict(old[0],start=2.2,end=3.1,alignment_score=.8)]
  self.assertIsNone(validate_candidate(old,new,0,4))
  for patch in [{'start':4.},{'alignment_score':.001},{'word':'No'},{'end':5.}]:self.assertIsNotNone(validate_candidate(old,[dict(new[0],**patch)],0,4))
 def test_pause_and_sentence(self):
  words=[{'word':w,'start':a,'end':b} for w,a,b in [('needed',0,.3),('that',.3,.5),('day.',.5,.9),('The',1,1.2),('centurion',1.2,2)]]
  chunks=split_words(words);self.assertTrue(any(c[-1]['word']=='day.' for c in chunks));self.assertEqual(sum(chunks,[]),words)
  words[2]['word']='day';words[3]['start']=1.6;words[3]['end']=1.8;words[4]['start']=1.8
  self.assertTrue(any(c[-1]['word']=='day' for c in split_words(words)))
 def test_gapless_lead_and_flags(self):
  words=[{'word':'One.','start':1.,'end':1.4,'timing_note':'Review this'},{'word':'Two.','start':2.,'end':2.4},{'word':'Three.','start':3.,'end':3.4}]
  d={'segments':[{'words':words}]};c=group_transcript(d,.2,4)
  self.assertEqual([x['start_ms'] for x in c],[800,1800,2800]);self.assertEqual([x['end_ms'] for x in c],[1800,2800,4000]);self.assertIn('Review this',c[0]['flags'])
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp);write_outputs(p,d,.2,4);self.assertNotIn('★',(p/'IMPORT - Grouped Lyrics.srt').read_text());self.assertIn('★',(p/'REVIEW ONLY - Flagged Lyrics.srt').read_text())
if __name__=='__main__':unittest.main()
