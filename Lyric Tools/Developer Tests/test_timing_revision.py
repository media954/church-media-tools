import sys, unittest
from pathlib import Path
from copy import deepcopy
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from timing_refine import refine_audio, reconcile, validate_candidate
from prepare_lyrics import group_transcript

class FakeAligner:
 def __init__(self, shifts): self.shifts=iter(shifts); self.calls=0
 def align(self,audio,words,offset):
  self.calls+=1;shift=next(self.shifts)
  return [dict(w,start=w['start']+shift,end=w['end']+shift,alignment_score=.9) for w in words]

class RevisionTests(unittest.TestCase):
 def data(self):return {'segments':[{'words':[{'word':'Yes','start':5.,'end':5.3}]}]}
 def test_large_shift_agreement(self):
  a=FakeAligner([1.6,1.6]);d=self.data();snapshot=deepcopy(d)
  # First context extends through 6.5, hence use short word + 1.6 = 6.9:
  # Structural guard correctly rejects truncated candidate; use longer final word.
  d['segments'][0]['words'].append({'word':'Lord','start':7.,'end':9.})
  a=FakeAligner([1.6,1.6])
  # Shift starts only; end kept inside window by mock custom.
  def align(audio,words,offset):
   return [dict(w,start=w['start']+1.6,end=w['start']+1.8,alignment_score=.9) for w in words]
  a.align=align
  result,report=refine_audio(np.zeros(16_000*15),d,a)
  self.assertEqual(report['accepted'],1);self.assertEqual(result['segments'][0]['words'][0]['start'],6.6)
  self.assertEqual(d['segments'][0]['words'][0],snapshot['segments'][0]['words'][0])
 def test_context_disagreement_retains(self):
  d=self.data();d['segments'][0]['words'][0]['end']=8.
  a=FakeAligner([1.6,2.2])
  # Keep end in window while moving onset.
  shifts=iter([1.6,2.2])
  a.align=lambda audio,words,offset:[dict(w,start=w['start']+next(shifts),end=8.,alignment_score=.9) for w in words]
  r,report=refine_audio(np.zeros(16_000*15),d,a)
  self.assertEqual(report['retained'],1);self.assertEqual(r['segments'][0]['words'][0]['start'],5.)
 def test_neighbor_conflict_rolls_back(self):
  s=[{'words':[{'start':1.}]},{'words':[{'start':2.}]}]
  reasons={0:None,1:'weak'}
  self.assertEqual(reconcile(s,{0:[{'start':3.}],1:None},reasons),set())
 def test_large_shift_not_automatic_rejection(self):
  a=[{'word':'Yes','start':1.,'end':2.}];b=[{'word':'Yes','start':4.,'end':5.,'alignment_score':.8}]
  self.assertIsNone(validate_candidate(a,b,0,10))
 def test_fixed_grouping(self):
  d={'segments':[{'group_word_counts':[2,1],'words':[{'word':w,'start':t,'end':t+.2} for w,t in [('Yes',1),('Lord',3),('Amen',5)]]}]}
  cues=group_transcript(d,.1,8)
  self.assertEqual([c['text'] for c in cues],['Yes Lord','Amen']);self.assertEqual(cues[0]['end_ms'],cues[1]['start_ms'])
if __name__=='__main__':unittest.main()
