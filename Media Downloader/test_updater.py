import json,shlex,tempfile,unittest,zipfile
from pathlib import Path,PurePosixPath
from unittest import mock
import updater
TEXT=lambda url:'1.8.1\n'
COMMIT={'sha':'a'*40,'commit':{'message':'Add lyrics page\n\nDetails','committer':{'date':'2026-12-07T10:00:00Z'}}}
class UpdaterTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.base=Path(self.tmp.name)
 def tearDown(self):self.tmp.cleanup()
 def tool(self,commit=None):
  root=self.base/'Media Tools.app'/'Contents'/'Resources'/'tool';root.mkdir(parents=True)
  if commit:(root/'build-info.json').write_text(json.dumps({'commit':commit,'built':'2026-12-01T00:00:00Z'}))
  return root
 def test_latest_parses(self):
  seen=[]
  def fetch(url):seen.append(url);return COMMIT
  def text(url):seen.append(url);return '1.8.1\n'
  latest=updater.latest(fetch,text)
  self.assertEqual(seen,['https://api.github.com/repos/media954/church-media-tools/commits/main',
                         'https://raw.githubusercontent.com/media954/church-media-tools/'+'a'*40+'/VERSION'])
  self.assertEqual(latest,{'sha':'a'*40,'short':'aaaaaaa','date':'2026-12-07T10:00:00Z','message':'Add lyrics page',
                           'version':'1.8.1','label':'1.8.1'})
 def test_latest_before_numbered_versions(self):
  # Commits from before VERSION existed (or a bad file) are named by their commit, and still offered.
  def missing(url):raise OSError('404')
  self.assertEqual(updater.latest(lambda url:COMMIT,missing)['label'],'aaaaaaa')
  self.assertIsNone(updater.latest(lambda url:COMMIT,lambda url:'<html>')['version'])
 def test_latest_network_error(self):
  def fetch(url):raise OSError('offline')
  with self.assertRaisesRegex(RuntimeError,'^Could not reach GitHub: offline'):updater.latest(fetch,TEXT)
 def test_latest_bad_reply(self):
  with self.assertRaisesRegex(RuntimeError,'^Could not reach GitHub'):updater.latest(lambda url:{'message':'API rate limit exceeded'},TEXT)
 def test_check_dev_mode(self):
  root=self.base/'repo'/'Media Downloader';root.mkdir(parents=True)
  result=updater.check(root,lambda url:COMMIT,fetch_text=TEXT)
  self.assertEqual(result['current'],'Development');self.assertFalse(result['can_update'])
  self.assertIn('installed app',result['reason'])
 def test_check_up_to_date_and_available(self):
  root=self.tool('a'*40)
  result=updater.check(root,lambda url:COMMIT,fetch_text=TEXT);self.assertFalse(result['available']);self.assertTrue(result['can_update']);self.assertEqual(result['current'],'aaaaaaa')
  (root/'build-info.json').write_text(json.dumps({'commit':'b'*40,'version':'1.8.0'}))
  result=updater.check(root,lambda url:COMMIT,fetch_text=TEXT)
  self.assertTrue(result['available']);self.assertEqual(result['current'],'1.8.0');self.assertEqual(result['latest']['label'],'1.8.1')
 def test_check_ignores_pushes_that_keep_the_release_number(self):
  # A Premiere panel release or a test report changes the commit but not VERSION: no app update.
  root=self.tool()
  (root/'build-info.json').write_text(json.dumps({'commit':'b'*40,'version':'1.8.1'}))
  self.assertFalse(updater.check(root,lambda url:COMMIT,fetch_text=TEXT)['available'])
  (root/'build-info.json').write_text(json.dumps({'commit':'b'*40,'version':'1.9.0'}))
  self.assertFalse(updater.check(root,lambda url:COMMIT,fetch_text=TEXT)['available'],'an older number on GitHub is no update')
  (root/'build-info.json').write_text(json.dumps({'commit':'b'*40,'version':'1.8.0'}))
  self.assertTrue(updater.check(root,lambda url:COMMIT,fetch_text=TEXT)['available'])
 def test_check_unknown_build_offers_update(self):
  self.assertTrue(updater.check(self.tool(),lambda url:COMMIT,fetch_text=TEXT)['available'])
 def test_repository_version_is_a_release_number(self):
  text=(Path(updater.__file__).resolve().parent.parent/'VERSION').read_text()
  self.assertIsNotNone(updater.clean_version(text))
 def test_safe_extract_rejects_traversal(self):
  archive=self.base/'bad.zip';dest=self.base/'out';dest.mkdir()
  with zipfile.ZipFile(archive,'w') as z:z.writestr('repo-main/ok.txt','ok');z.writestr('../evil.txt','x')
  with self.assertRaisesRegex(ValueError,'Unsafe path in update archive'):updater.safe_extract(archive,dest)
  self.assertFalse((self.base/'evil.txt').exists());self.assertFalse((dest/'repo-main').exists())
 def test_safe_extract_rejects_absolute(self):
  archive=self.base/'abs.zip';dest=self.base/'out';dest.mkdir()
  with zipfile.ZipFile(archive,'w') as z:z.writestr('/etc/evil','x')
  with self.assertRaises(ValueError):updater.safe_extract(archive,dest)
 def test_safe_extract_returns_top_folder(self):
  archive=self.base/'good.zip';dest=self.base/'out';dest.mkdir()
  with zipfile.ZipFile(archive,'w') as z:z.writestr('church-media-tools-abc/README.md','hi');z.writestr('church-media-tools-abc/Media Downloader/server.py','x')
  top=updater.safe_extract(archive,dest)
  self.assertEqual(top,dest/'church-media-tools-abc');self.assertEqual((top/'README.md').read_text(),'hi')
 def test_swap_script_quotes_paths(self):
  old=PurePosixPath("/Applications/Media Tools'.app");new=PurePosixPath('/tmp/new build/Media Tools.app');backup=PurePosixPath('/tmp/back up')
  script=updater.swap_script(4242,old,new,backup)
  for path in (old,new,backup):self.assertIn(shlex.quote(str(path)),script)
  self.assertNotIn(f'"{old}"',script);self.assertIn('kill -0 4242',script);self.assertTrue(script.startswith('#!/bin/zsh'))
 def test_swap_script_gives_up_if_app_stays_open(self):
  script=updater.swap_script(4242,PurePosixPath('/Applications/Media Tools.app'),PurePosixPath('/tmp/u/Media Tools.app'),PurePosixPath('/tmp/b'))
  wait=script.index('kill -0 4242 2>/dev/null || break');give_up=script.index('kill -0 4242 2>/dev/null && exit 0');move=script.index('mv -- "$old" "$backup/"')
  self.assertLess(wait,give_up);self.assertLess(give_up,move)
 def test_swap_script_clears_partial_copy_before_rollback(self):
  script=updater.swap_script(1,PurePosixPath('/A/Media Tools.app'),PurePosixPath('/tmp/u/Media Tools.app'),PurePosixPath('/tmp/b'))
  rollback=script.index('else');self.assertLess(script.index('rm -rf -- "$old"',rollback),script.index('mv -- "$backup/"',rollback))
  self.assertIn('swap-failed.txt',script)
 def test_swap_script_keeps_previous_backup_until_success(self):
  script=updater.swap_script(1,PurePosixPath('/A/Media Tools.app'),PurePosixPath('/tmp/u/Media Tools.app'),PurePosixPath('/tmp/b'))
  self.assertNotIn('rm -rf -- "$backup"\n',script)
  aside=script.index('mv -- "$backup" "$backup.old"');placed=script.index('mv -- "$new" "$old"')
  self.assertLess(aside,placed);self.assertGreater(script.index('rm -rf -- "$work" "$backup.old"'),placed)
  self.assertIn('if ! undo=$(mv -- "$backup/"',script)
 def test_check_reports_last_swap_failure_once(self):
  root=self.tool('a'*40);storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  (storage/'updates'/'swap-failed.txt').write_text('mv: Permission denied')
  self.assertIn('Permission denied',updater.check(root,lambda url:COMMIT,storage,TEXT)['last_error'])
  self.assertEqual(updater.check(root,lambda url:COMMIT,storage,TEXT)['last_error'],'')
 def test_failed_check_keeps_last_swap_failure(self):
  root=self.tool('a'*40);storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  marker=storage/'updates'/'swap-failed.txt';marker.write_text('mv: Permission denied')
  def offline(url):raise OSError('offline')
  with self.assertRaises(RuntimeError):updater.check(root,offline,storage,TEXT)
  self.assertTrue(marker.exists(),'an offline check must not lose the installation error')
  self.assertIn('Permission denied',updater.check(root,lambda url:COMMIT,storage,TEXT)['last_error'])
  self.assertFalse(marker.exists())
 def test_new_update_attempt_clears_last_swap_failure(self):
  storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  marker=storage/'updates'/'swap-failed.txt';marker.write_text('mv: Permission denied')
  with mock.patch.object(updater,'latest',side_effect=RuntimeError('Could not reach GitHub: offline')):
   with self.assertRaises(RuntimeError):updater.update({},{},None,self.tool('a'*40),storage)
  self.assertFalse(marker.exists())
 def test_app_bundle(self):
  self.assertEqual(updater.app_bundle(self.tool()),self.base/'Media Tools.app')
  self.assertIsNone(updater.app_bundle(self.base/'repo'/'Media Downloader'))
 def test_build_info_missing(self):
  self.assertEqual(updater.build_info(self.base)['commit'],None)
 def test_numbered_build_without_githubs_number_reports_a_failed_check(self):
  # A numbered build compares numbers: with GitHub's VERSION unreadable, no update is offered.
  root=self.tool();(root/'build-info.json').write_text(json.dumps({'commit':'b'*40,'version':'1.8.1'}))
  def missing(url):raise OSError('404')
  with self.assertRaisesRegex(RuntimeError,'version number'):updater.check(root,lambda url:COMMIT,fetch_text=missing)
  # A build from before numbering still compares commits, as before.
  (root/'build-info.json').write_text(json.dumps({'commit':'b'*40}))
  self.assertTrue(updater.check(root,lambda url:COMMIT,fetch_text=missing)['available'])
 def test_new_attempt_clears_stale_update_folders_but_keeps_the_backup_and_notes(self):
  updates=self.base/'storage'/'updates'
  for name in ('previous','old-sha-build','c'*40):(updates/name).mkdir(parents=True)
  for name in ('swap.log','swap-failed.txt','stray.zip'):(updates/name).write_text('x')
  updater.clean_updates(updates)
  self.assertEqual(sorted(p.name for p in updates.iterdir()),['previous','swap-failed.txt','swap.log'])
  updater.clean_updates(self.base/'missing')   # nothing there yet: no error
 def test_swap_script_reopens_the_app_if_the_last_backup_cannot_be_set_aside(self):
  script=updater.swap_script(1,PurePosixPath('/A/Media Tools.app'),PurePosixPath('/tmp/u/Media Tools.app'),PurePosixPath('/tmp/b'))
  aside=script.index('mv -- "$backup" "$backup.old"');moved=script.index('mv -- "$old" "$backup/"')
  block=script[aside:moved]
  self.assertNotIn('|| exit 1',block)
  self.assertIn('swap-failed.txt',block);self.assertIn('open -- "$old"',block);self.assertIn('exit 1',block)
 def test_launch_swap_closes_its_log_handle(self):
  work=self.base/'updates'/('a'*40);work.mkdir(parents=True);script=work/'swap.zsh';script.write_text('')
  seen={}
  def popen(args,**kw):seen['log']=kw['stdout'];return mock.Mock()
  with mock.patch.object(updater.subprocess,'Popen',popen):updater.launch_swap(script)
  self.assertTrue(seen['log'].closed)
  self.assertTrue((self.base/'updates'/'swap.log').exists())
 def test_checks_at_the_same_time_ask_github_once(self):
  # The quiet check at opening and Check for updates arrive together: one GitHub request, one shared answer.
  import threading
  root=self.tool('a'*40);storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  (storage/'updates'/'swap-failed.txt').write_text('mv: Permission denied')
  asked=[];release=threading.Event();started=threading.Event()
  def slow(url):asked.append(url);started.set();release.wait(5);return COMMIT
  results=[None]*3
  def run(i):results[i]=updater.shared_check(root,storage,slow,TEXT)
  threads=[threading.Thread(target=run,args=(i,)) for i in range(3)]
  threads[0].start();self.assertTrue(started.wait(5))
  for t in threads[1:]:t.start()
  import time;time.sleep(0.1);release.set()
  for t in threads:t.join(5)
  self.assertEqual(len(asked),1,'one GitHub request for three checks')
  self.assertTrue(all(r is results[0] for r in results),'every caller gets the same answer')
  self.assertIn('Permission denied',results[1]['last_error'],'the failed install report reaches every caller')
  # Finished: the next check asks GitHub again.
  updater.shared_check(root,storage,lambda url:(asked.append(url),COMMIT)[1],TEXT)
  self.assertEqual(len(asked),2)
 def test_a_failed_shared_check_fails_for_everyone_waiting_then_clears(self):
  import threading
  root=self.tool('a'*40);release=threading.Event();started=threading.Event();asked=[]
  def offline(url):asked.append(url);started.set();release.wait(5);raise OSError('offline')
  errors=[]
  def run():
   try:updater.shared_check(root,None,offline,TEXT)
   except RuntimeError as e:errors.append(str(e))
  threads=[threading.Thread(target=run) for _ in range(2)]
  threads[0].start();self.assertTrue(started.wait(5));threads[1].start()
  import time;time.sleep(0.1);release.set()
  for t in threads:t.join(5)
  self.assertEqual(len(asked),1);self.assertEqual(len(errors),2)
  self.assertTrue(all(e.startswith('Could not reach GitHub: offline') for e in errors))
  # A later check isn't stuck on the failed one, and its newer answer stands.
  self.assertFalse(updater.shared_check(root,None,lambda url:COMMIT,TEXT)['available'])
 def test_a_check_that_waits_too_long_gives_up_without_a_second_request(self):
  import threading
  root=self.tool('a'*40);release=threading.Event();started=threading.Event();asked=[]
  def slow(url):asked.append(url);started.set();release.wait(5);return COMMIT
  leader=threading.Thread(target=lambda:updater.shared_check(root,None,slow,TEXT));leader.start()
  self.assertTrue(started.wait(5))
  with self.assertRaisesRegex(RuntimeError,'too long'):updater.shared_check(root,None,slow,TEXT,wait=0.05)
  release.set();leader.join(5)
  self.assertEqual(len(asked),1)
 def test_server_uses_the_shared_check(self):
  text=(Path(updater.__file__).resolve().parent/'server.py').read_text(encoding='utf-8')
  self.assertIn("'/update/check': result=updater.shared_check(ROOT,storage=STORAGE)",text)
if __name__=='__main__':unittest.main()
