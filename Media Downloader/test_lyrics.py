import hashlib,math,os,tempfile,threading,time,unittest
from pathlib import Path
import lyrics
class LyricsTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.base=Path(self.tmp.name)
 def tearDown(self):self.tmp.cleanup()
 def bundled(self):
  return lyrics.paths(self.base/'App.app'/'Contents'/'Resources'/'tool',self.base/'storage',self.base/'Downloads',True)
 def test_paths_bundled_and_dev(self):
  p=self.bundled();tool=self.base/'App.app'/'Contents'/'Resources'/'tool'
  self.assertEqual(p['scripts'],tool/'lyrics');self.assertEqual(p['env'],self.base/'storage'/'lyrics'/'venv')
  self.assertEqual(p['models'],self.base/'storage'/'lyrics'/'models');self.assertEqual(p['output'],self.base/'Downloads'/'Lyrics')
  self.assertEqual(p['bin'],tool/'bin');self.assertEqual(p['python'],p['env']/'bin'/'python')
  self.assertEqual(p['requirements'],tool/'lyrics'/'requirements.txt')
  d=lyrics.paths(self.base/'repo'/'Media Downloader',self.base/'storage',self.base/'Downloads',False);scripts=self.base/'repo'/'Lyric Tools'
  self.assertEqual(d['scripts'],scripts);self.assertEqual(d['env'],scripts/'.venv');self.assertEqual(d['models'],scripts/'models')
  self.assertEqual(d['output'],scripts/'Transcripts');self.assertEqual(d['bin'],scripts/'.venv'/'bin')
  self.assertEqual(d['requirements'],scripts/'requirements.txt')
 def install(self,p):
  p['python'].parent.mkdir(parents=True,exist_ok=True);p['python'].write_text('')
  for folder,names in lyrics.MODEL_FILES.items():
   (p['models']/folder).mkdir(parents=True,exist_ok=True)
   for name in names:(p['models']/folder/name).write_text('')
 def test_status_states(self):
  p=self.bundled()
  self.assertEqual(lyrics.status(p,'x86_64')['state'],'unsupported')
  self.assertEqual(lyrics.status(p,'arm64')['state'],'needs-setup')
  self.install(p)
  p['requirements'].parent.mkdir(parents=True);p['requirements'].write_bytes(b'mlx-whisper==1\n')
  (p['env']/'.requirements-sha256').write_text('stale')
  self.assertEqual(lyrics.status(p,'arm64')['state'],'needs-update')
  (p['env']/'.requirements-sha256').write_text(hashlib.sha256(b'mlx-whisper==1\n').hexdigest())
  self.assertEqual(lyrics.status(p,'arm64')['state'],'ready')
 def test_missing_pieces_need_repair(self):
  p=self.bundled();self.install(p)
  (p['models']/'whisper-large-v3'/'weights.npz').unlink();p['python'].unlink()
  state=lyrics.status(p,'arm64')
  self.assertEqual(state['state'],'needs-repair')
  self.assertIn('Python environment',state['details']);self.assertIn('weights.npz',state['details'])
 def test_original_only_setup_needs_no_alignment_model(self):
  # A clean Original-only setup is Ready with Whisper alone; an older setup's extra model is ignored.
  p=self.bundled();self.install(p)
  self.assertEqual(list(lyrics.MODEL_FILES),['whisper-large-v3'])
  p['requirements'].parent.mkdir(parents=True);p['requirements'].write_bytes(b'mlx-whisper==1\n')
  (p['env']/'.requirements-sha256').write_text(hashlib.sha256(b'mlx-whisper==1\n').hexdigest())
  self.assertFalse((p['models']/'wav2vec2-base-960h').exists())
  self.assertEqual(lyrics.status(p,'arm64')['state'],'ready')
 def test_previous_requirements_stay_ready(self):
  # Installed for the old requirements (Whisper plus Timing trial packages): no update needed.
  p=self.bundled();self.install(p)
  p['requirements'].parent.mkdir(parents=True);p['requirements'].write_bytes(b'mlx-whisper==2\n')
  (p['env']/'.requirements-sha256').write_text(next(iter(lyrics.COMPATIBLE_STAMPS)))
  self.assertEqual(lyrics.status(p,'arm64')['state'],'ready')
 def test_requirements_have_no_alignment_packages(self):
  text=(Path(lyrics.__file__).resolve().parent.parent/'Lyric Tools'/'requirements.txt').read_text()
  packages=[l.split('==')[0] for l in text.splitlines() if l and not l.startswith('#')]
  self.assertIn('mlx-whisper',packages);self.assertNotIn('transformers',packages)
 def test_dev_checkout_without_stamp_is_ready(self):
  p=lyrics.paths(self.base/'repo'/'Media Downloader',self.base/'storage',self.base/'Downloads',False)
  self.install(p)
  p['requirements'].write_bytes(b'x\n')
  self.assertEqual(lyrics.status(p,'arm64')['state'],'ready')
 def test_setup_rebuilds_broken_environment(self):
  from unittest import mock
  p=self.bundled();p['python'].parent.mkdir(parents=True);p['python'].write_text('');(p['env']/'junk').write_text('')
  p['requirements'].parent.mkdir(parents=True);p['requirements'].write_bytes(b'x\n')
  calls=[]
  def run(job,args,env=None):calls.append(args)
  with mock.patch.object(lyrics,'python_runs',return_value=False),mock.patch.object(lyrics,'environment_works',return_value=False),mock.patch.object(lyrics,'install_pip') as pip:
   lyrics.setup({},{},run,p,'/app/python3')
  self.assertFalse((p['env']/'junk').exists())
  # No ensurepip needed: the environment is made without pip, then pip is added.
  self.assertEqual(calls[0],['/app/python3','-m','venv','--without-pip',str(p['env'])])
  pip.assert_called_once()
 def pip_paths(self):
  p=self.bundled();p['env'].mkdir(parents=True);return p
 def test_pip_from_the_app_python(self):
  from unittest import mock
  p=self.pip_paths();calls=[];downloads=[]
  def run(job,args,env=None):calls.append(args)
  with mock.patch.object(lyrics,'environment_works',return_value=True):
   lyrics.install_pip({},run,p,'/app/python3',{},download=lambda u,t:downloads.append(u))
  self.assertEqual(calls,[['/app/python3','-m','pip','--python',str(p['python']),'install','--disable-pip-version-check','pip']])
  self.assertEqual(downloads,[])
 def test_pip_falls_back_to_get_pip(self):
  from unittest import mock
  p=self.pip_paths();calls=[];downloads=[]
  def run(job,args,env=None):
   calls.append(args)
   if '--python' in args:raise RuntimeError('no such option: --python')
  def download(url,target):downloads.append(url);Path(target).write_text('# installer')
  # The app's pip exists but is too old for --python; afterwards the environment's pip works.
  answers=iter([True,True])
  with mock.patch.object(lyrics,'environment_works',side_effect=lambda py,job=None:next(answers)):
   lyrics.install_pip({},run,p,'/app/python3',{},download=download)
  self.assertEqual(downloads,[lyrics.GET_PIP])
  self.assertEqual(calls[-1],[str(p['python']),str(p['env']/'get-pip.py'),'--disable-pip-version-check'])
  self.assertFalse((p['env']/'get-pip.py').exists())
 def test_pip_failure_is_explained(self):
  from unittest import mock
  p=self.pip_paths()
  with mock.patch.object(lyrics,'environment_works',return_value=False):
   with self.assertRaisesRegex(RuntimeError,'pip'):
    lyrics.install_pip({},lambda *a,**k:None,p,'/app/python3',{},download=lambda u,t:Path(t).write_text(''))
 def test_setup_checks_stop_when_cancelled(self):
  from unittest import mock
  job={}
  with mock.patch.object(lyrics.engine,'cancellable',return_value=True) as run:
   self.assertTrue(lyrics.environment_works('/env/python',job))
   self.assertTrue(lyrics.python_runs('/env/python',job))
  self.assertTrue(all(call.args[0] is job for call in run.call_args_list))
  self.assertEqual(run.call_args.kwargs['timeout'],60)
  job['cancel']=True
  with self.assertRaises(InterruptedError):lyrics.python_runs('/env/python',job)
 def test_command_keeps_path_as_one_argument(self):
  p=self.bundled();song=self.base/"It's “Grace” – Live.mp3";song.write_text('')
  cmd=lyrics.command(p,str(song),0.5)
  self.assertEqual(cmd,[str(p['python']),str(p['scripts']/'prepare_lyrics.py'),str(song),'--lead','0.5'])
 def test_older_mode_choice_is_ignored(self):
  # A page or saved choice from before still sends mode: 'timing-trial'; Original runs.
  p=self.bundled();song=self.base/'song.mp3';song.write_text('');calls=[]
  from unittest import mock
  def run(job,args,env=None):calls.append(args);job['result']={'srt':'x'}
  with mock.patch.object(lyrics,'status',return_value={'state':'ready'}):
   lyrics.prepare({},{'source':str(song),'mode':'timing-trial','lead':0},run,p)
  self.assertNotIn('--mode',calls[0]);self.assertNotIn('timing-trial',calls[0])
 def test_command_rejects(self):
  p=self.bundled();song=self.base/'song.mp3';song.write_text('')
  for source,lead in [(str(self.base/'missing.mp3'),.5),(str(song),-1),(str(song),6),(str(song),math.nan),(str(song),'abc')]:
   with self.assertRaises(ValueError):lyrics.command(p,source,lead)
 def test_environment_sets_paths(self):
  p=self.bundled();env=lyrics.environment(p)
  self.assertEqual(env['VF_LYRICS_MODELS'],str(p['models']));self.assertEqual(env['VF_LYRICS_BIN'],str(p['bin']))
  self.assertEqual(env['VF_LYRICS_OUTPUT'],str(p['output']));self.assertTrue(env['PATH'].startswith(str(p['bin'])+os.pathsep))
 def test_run_reads_stage_and_result_markers(self):
  import server,sys
  job={}
  server.run(job,[sys.executable,'-c','print("VFSTAGE Grouping lyrics");print(\'VFRESULT {"srt": "/x/IMPORT.srt", "screens": 3}\')'])
  self.assertEqual(job['stage'],'Grouping lyrics');self.assertEqual(job['result']['screens'],3);self.assertEqual(job['file'],'/x/IMPORT.srt')
  self.assertNotIn('VFRESULT',job['log'])
 def test_second_job_refused(self):
  import server
  gate=threading.Event()
  server.start_job(lambda job,req:gate.wait(5),{})
  try:
   with self.assertRaisesRegex(ValueError,'Wait for the current job'):server.start_job(lambda job,req:None,{})
  finally:
   gate.set()
   for _ in range(50):
    if not any(j['state']=='running' for j in server.JOBS.values()):break
    time.sleep(.02)
if __name__=='__main__':unittest.main()
