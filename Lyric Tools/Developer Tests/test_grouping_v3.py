import unittest,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from prepare_lyrics import split_words,phrase_text,group_transcript

def words(text,starts=None):
 tokens=text.split();starts=starts or [i*.3 for i in range(len(tokens))]
 return [dict(word=t,start=s,end=s+.2) for t,s in zip(tokens,starts)]

class GroupingTests(unittest.TestCase):
 def test_linking_fragments(self):
  for phrase in ['So I expect a miracle today','If I just believe and say','to those who believe and say']:
   w=words(phrase);groups=split_words(w)
   self.assertEqual([phrase_text(g) for g in groups],[phrase]);self.assertEqual(sum(groups,[]),w)
 def test_brief_pause_after_so(self):
  w=words('So I expect a miracle today',[0,.84,1.04,2.1,2.3,3.94])
  # The pause after the article belongs to the following noun, not a new screen.
  self.assertNotIn('So I',[phrase_text(g) for g in split_words(w)])
 def test_held_function_word_can_stand_alone(self):
  w=words('I believe in you',[0,2.5,2.8,3.1]);w[0]['end']=2
  self.assertEqual(phrase_text(split_words(w)[0]),'I')
 def test_long_display_hold_is_not_sung_duration(self):
  w=words('to those',[0,.3]);w+=words('who believe and say',[1,1.3,1.6,1.9])
  self.assertEqual(len(split_words(w)),1)
 def test_sentence_and_repetition(self):
  w=words('Amen. Amen.');self.assertEqual(len(split_words(w)),2)
 def test_lead_changes_only_display(self):
  d={'segments':[{'words':words('One. Two. Three.',[1,3,5])}]}
  a=group_transcript(d,.1,8);b=group_transcript(d,.5,8)
  self.assertEqual([c['text'] for c in a],[c['text'] for c in b])
  for x,y in zip(a,b):
   self.assertEqual(x['sung_start'],y['sung_start']);self.assertEqual(x['start_ms']-y['start_ms'],400)
  self.assertTrue(all(x['end_ms']==y['start_ms'] for x,y in zip(b,b[1:])))
if __name__=='__main__':unittest.main()
