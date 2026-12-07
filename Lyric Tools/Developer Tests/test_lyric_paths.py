import os,sys,tempfile,unittest
from pathlib import Path
from unittest import mock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import lyric_paths
KEYS=('VF_LYRICS_MODELS','VF_LYRICS_BIN','VF_LYRICS_OUTPUT')
class LyricPathTests(unittest.TestCase):
 def test_defaults_are_repo_relative(self):
  env={k:v for k,v in os.environ.items() if k not in KEYS}
  with mock.patch.dict(os.environ,env,clear=True):
   root=Path(lyric_paths.__file__).resolve().parent
   self.assertEqual(lyric_paths.models_dir(),root/'models')
   self.assertEqual(lyric_paths.bin_dir(),root/'.venv'/'bin')
   self.assertEqual(lyric_paths.ffmpeg(),root/'.venv'/'bin'/'ffmpeg')
   self.assertEqual(lyric_paths.output_root(),root/'Transcripts')
 def test_env_overrides(self):
  with tempfile.TemporaryDirectory() as tmp:
   models,bins,out=(str(Path(tmp)/n) for n in ('m','b','o'))
   with mock.patch.dict(os.environ,{'VF_LYRICS_MODELS':models,'VF_LYRICS_BIN':bins,'VF_LYRICS_OUTPUT':out}):
    self.assertEqual(lyric_paths.models_dir(),Path(models))
    self.assertEqual(lyric_paths.bin_dir(),Path(bins))
    self.assertEqual(lyric_paths.ffmpeg(),Path(bins)/'ffmpeg')
    self.assertEqual(lyric_paths.output_root(),Path(out))
if __name__=='__main__':unittest.main()
