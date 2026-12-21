import io,json,shlex,tempfile,unittest,urllib.error,zipfile
from pathlib import Path,PurePosixPath
from unittest import mock
import updater
SHAS={'1.40.0':'c'*40,'1.39.4':'b'*40,'1.39.3':'a'*40,'1.41.0':'e'*40}
NONE=lambda url:[]   # GitHub with no release tags yet
def run(state,app='github-actions',name='build'):
 status,conclusion=('completed',state) if state in ('success','failure','cancelled') else (state,None)
 return {'name':name,'status':status,'conclusion':conclusion,'app':{'slug':app}}
def github(states,tags=('v1.39.3','panel-2.6.0','v1.40.0','v1.39.4','v1.4','main'),asked=None):
 """A fake GitHub: tags, the `build` check-runs per version (a state, a list of runs, or missing = not
 started) and each release commit."""
 by_sha={sha:v for v,sha in SHAS.items()}
 def fetch(url):
  if asked is not None:asked.append(url)
  if url==updater.TAGS_URL:return [{'name':t,'commit':{'sha':SHAS.get(t[1:],'d'*40)}} for t in tags]
  sha=url.split('/commits/')[1].split('/')[0];version=by_sha[sha]
  if url.endswith('/check-runs?check_name=build'):
   state=states.get(version,[]);return {'total_count':1,'check_runs':state if isinstance(state,list) else [run(state)]}
  if url==updater.COMMIT_URL.format(sha=sha):
   return {'sha':sha,'commit':{'message':f'{version}: Title\n\nDetails','committer':{'date':'2026-12-16T10:00:00Z'}}}
  raise AssertionError(url)
 return fetch
class UpdaterTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.base=Path(self.tmp.name)
 def tearDown(self):self.tmp.cleanup()
 def tool(self,commit=None,version=None):
  root=self.base/'Media Tools.app'/'Contents'/'Resources'/'tool';root.mkdir(parents=True,exist_ok=True)
  if commit:(root/'build-info.json').write_text(json.dumps({'commit':commit,'version':version,'built':'2026-12-01T00:00:00Z'}))
  return root
 def test_newest_green_release_is_offered_with_few_requests(self):
  asked=[]
  found,waiting=updater.latest({'commit':'b'*40,'version':'1.39.4'},github({'1.40.0':'success'},asked=asked))
  self.assertEqual(found,{'sha':'c'*40,'short':'ccccccc','version':'1.40.0','label':'1.40.0',
                          'date':'2026-12-16T10:00:00Z','message':'1.40.0: Title'})
  self.assertIsNone(waiting)
  self.assertEqual(asked,['https://api.github.com/repos/media954/church-media-tools/tags?per_page=100',
                          'https://api.github.com/repos/media954/church-media-tools/commits/'+'c'*40+'/check-runs?check_name=build',
                          'https://api.github.com/repos/media954/church-media-tools/commits/'+'c'*40])
 def test_a_red_release_is_skipped_for_the_newest_green_one(self):
  info={'commit':'a'*40,'version':'1.39.3'}
  found,waiting=updater.latest(info,github({'1.40.0':'failure','1.39.4':'success'}))
  self.assertEqual((found['version'],found['sha'],waiting),('1.39.4','b'*40,None))
 def test_a_release_still_being_checked_is_not_offered_but_noted(self):
  info={'commit':'a'*40,'version':'1.39.3'}
  found,waiting=updater.latest(info,github({'1.40.0':'in_progress','1.39.4':'success'}))
  self.assertEqual((found['version'],waiting),('1.39.4','1.40.0'))
  # A build that never started (no check-run yet) is still being checked too.
  found,waiting=updater.latest(info,github({}));self.assertEqual((found,waiting),(None,'1.40.0'))
 def test_a_red_run_then_a_green_rerun_counts_as_green(self):
  info={'commit':'b'*40,'version':'1.39.4'}
  found,_=updater.latest(info,github({'1.40.0':[run('failure'),run('success')]}))
  self.assertEqual(found['version'],'1.40.0')
  found,waiting=updater.latest(info,github({'1.40.0':[run('failure'),run('cancelled')]}))
  self.assertEqual((found,waiting),(None,None),'only failed: not offered, not waiting')
 def test_only_github_actions_build_job_counts(self):
  info={'commit':'b'*40,'version':'1.39.4'}
  for runs in ([run('success',app='someone-else')],[run('success',name='lint')]):
   self.assertIsNone(updater.latest(info,github({'1.40.0':runs}))[0])
 def test_no_newer_release_asks_only_for_the_tags(self):
  asked=[]
  self.assertEqual(updater.latest({'commit':'c'*40,'version':'1.40.0'},github({'1.40.0':'success'},asked=asked)),(None,None))
  self.assertEqual(asked,[updater.TAGS_URL])
  self.assertEqual(updater.latest({'commit':'c'*40,'version':'1.40.0'},NONE),(None,None))
 def test_at_most_a_few_releases_are_checked(self):
  asked=[]
  info={'commit':'0'*40,'version':'1.0.0'}
  tags=('v1.41.0','v1.40.0','v1.39.4','v1.39.3')
  self.assertEqual(updater.latest(info,github({'1.39.3':'success'},tags,asked)),(None,'1.41.0'))
  self.assertEqual(len(asked),1+updater.MOST_CHECKED)
 def test_latest_network_error(self):
  def fetch(url):raise OSError('offline')
  with self.assertRaisesRegex(RuntimeError,'^Could not reach GitHub: offline'):updater.latest({},fetch)
 def test_latest_bad_reply(self):
  with self.assertRaisesRegex(RuntimeError,'^Could not reach GitHub: API rate limit exceeded'):
   updater.latest({},lambda url:{'message':'API rate limit exceeded'})
  def checks_limited(url):return [{'name':'v1.40.0','commit':{'sha':'c'*40}}] if url==updater.TAGS_URL else {'message':'API rate limit exceeded'}
  with self.assertRaisesRegex(RuntimeError,'rate limit'):updater.latest({},checks_limited)
 def test_check_dev_mode(self):
  root=self.base/'repo'/'Media Downloader';root.mkdir(parents=True)
  result=updater.check(root,github({'1.40.0':'success'}))
  self.assertEqual(result['current'],'Development');self.assertFalse(result['can_update'])
  self.assertIn('installed app',result['reason']);self.assertEqual(result['latest']['label'],'1.40.0')
 def test_check_up_to_date_and_available(self):
  root=self.tool('c'*40,'1.40.0')
  result=updater.check(root,github({'1.40.0':'success'}))
  self.assertFalse(result['available']);self.assertTrue(result['can_update']);self.assertEqual(result['current'],'1.40.0')
  # Nothing newer: the page names this build.
  self.assertEqual((result['latest']['label'],result['latest']['short'],result['latest']['message']),('1.40.0','ccccccc',''))
  self.tool('b'*40,'1.39.4')
  result=updater.check(root,github({'1.40.0':'success'}))
  self.assertTrue(result['available']);self.assertEqual(result['current'],'1.39.4');self.assertEqual(result['latest']['label'],'1.40.0')
 def test_check_says_up_to_date_while_a_newer_release_is_checked(self):
  root=self.tool('b'*40,'1.39.4')
  result=updater.check(root,github({'1.40.0':'queued'}))
  self.assertFalse(result['available']);self.assertEqual(result['waiting'],'1.40.0')
  self.assertEqual(result['latest']['label'],'1.39.4');self.assertIn('1.40.0 is still being checked',result['latest']['message'])
 def test_check_never_offers_an_older_or_equal_release(self):
  for mine in ('1.40.0','1.41.0','1.40.1'):
   self.tool('f'*40,mine)
   self.assertFalse(updater.check(self.tool(),github({'1.40.0':'success','1.39.4':'success'}))['available'],mine)
 def test_check_unknown_build_offers_update(self):
  self.assertTrue(updater.check(self.tool(),github({'1.40.0':'success'}))['available'])
 def test_update_builds_exactly_the_green_release(self):
  root=self.tool('b'*40,'1.39.4');storage=self.base/'storage';seen={}
  found={'sha':'c'*40,'short':'ccccccc','version':'1.40.0','label':'1.40.0','message':'1.40.0: Title','date':''}
  def build(job,run,bundle,target,work):seen['target']=target
  with mock.patch.object(updater,'latest',return_value=(found,None)),mock.patch.object(updater,'build_update',build):
   job={};updater.update(job,{},None,root,storage)
  self.assertEqual(seen['target']['sha'],'c'*40);self.assertEqual(job['result']['version'],'1.40.0')
 def test_update_refuses_a_release_that_is_not_newer(self):
  root=self.tool('b'*40,'1.39.4');storage=self.base/'storage'
  older={'sha':'a'*40,'short':'aaaaaaa','version':'1.39.3','label':'1.39.3','message':'','date':''}
  for answer in ((older,None),(None,'1.40.0')):
   with mock.patch.object(updater,'latest',return_value=answer),mock.patch.object(updater,'build_update') as build:
    with self.assertRaisesRegex(ValueError,'already up to date'):updater.update({},{},None,root,storage)
   build.assert_not_called()
 def test_verify_rejects_a_build_whose_version_is_not_the_release(self):
  app=self.base/'New.app';tool=app/'Contents'/'Resources'/'tool';tool.mkdir(parents=True)
  (app/'Contents'/'MacOS').mkdir();(app/'Contents'/'MacOS'/'MediaDownloader').write_text('x')
  for name in ('server.py','index.html'):(tool/name).write_text('x')
  (tool/'build-info.json').write_text(json.dumps({'commit':'c'*40,'version':'1.39.9'}))
  with self.assertRaisesRegex(RuntimeError,'does not match'):updater.verify(app,'c'*40,'1.40.0')
 def test_unchanged_replies_come_from_the_etag_cache(self):
  updater._ETAGS.clear();self.addCleanup(updater._ETAGS.clear);sent=[]
  class Reply(io.BytesIO):
   headers={'ETag':'"abc"'}
   def __enter__(self):return self
   def __exit__(self,*a):return False
  def urlopen(request,timeout):
   sent.append(request.get_header('If-none-match'))
   if len(sent)==1:return Reply(b'[{"name": "v1.40.0"}]')
   raise urllib.error.HTTPError(request.full_url,304,'Not Modified',{},None)
  with mock.patch.object(updater.urllib.request,'urlopen',urlopen):
   first=updater.urlopen_json(updater.TAGS_URL);second=updater.urlopen_json(updater.TAGS_URL)
  self.assertEqual(first,second);self.assertEqual(sent,[None,'"abc"'])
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
  root=self.tool('c'*40,'1.40.0');storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  (storage/'updates'/'swap-failed.txt').write_text('mv: Permission denied')
  self.assertIn('Permission denied',updater.check(root,NONE,storage)['last_error'])
  self.assertEqual(updater.check(root,NONE,storage)['last_error'],'')
 def test_failed_check_keeps_last_swap_failure(self):
  root=self.tool('c'*40,'1.40.0');storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  marker=storage/'updates'/'swap-failed.txt';marker.write_text('mv: Permission denied')
  def offline(url):raise OSError('offline')
  with self.assertRaises(RuntimeError):updater.check(root,offline,storage)
  self.assertTrue(marker.exists(),'an offline check must not lose the installation error')
  self.assertIn('Permission denied',updater.check(root,NONE,storage)['last_error'])
  self.assertFalse(marker.exists())
 def test_new_update_attempt_clears_last_swap_failure(self):
  storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  marker=storage/'updates'/'swap-failed.txt';marker.write_text('mv: Permission denied')
  with mock.patch.object(updater,'latest',side_effect=RuntimeError('Could not reach GitHub: offline')):
   with self.assertRaises(RuntimeError):updater.update({},{},None,self.tool('c'*40,'1.40.0'),storage)
  self.assertFalse(marker.exists())
 def test_app_bundle(self):
  self.assertEqual(updater.app_bundle(self.tool()),self.base/'Media Tools.app')
  self.assertIsNone(updater.app_bundle(self.base/'repo'/'Media Downloader'))
 def test_build_info_missing(self):
  self.assertEqual(updater.build_info(self.base)['commit'],None)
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
  root=self.tool('c'*40,'1.40.0');storage=self.base/'storage';(storage/'updates').mkdir(parents=True)
  (storage/'updates'/'swap-failed.txt').write_text('mv: Permission denied')
  asked=[];release=threading.Event();started=threading.Event()
  def slow(url):asked.append(url);started.set();release.wait(5);return []
  results=[None]*3
  def run(i):results[i]=updater.shared_check(root,storage,slow)
  threads=[threading.Thread(target=run,args=(i,)) for i in range(3)]
  threads[0].start();self.assertTrue(started.wait(5))
  for t in threads[1:]:t.start()
  import time;time.sleep(0.1);release.set()
  for t in threads:t.join(5)
  self.assertEqual(len(asked),1,'one GitHub request for three checks')
  self.assertTrue(all(r is results[0] for r in results),'every caller gets the same answer')
  self.assertIn('Permission denied',results[1]['last_error'],'the failed install report reaches every caller')
  # Finished: the next check asks GitHub again.
  updater.shared_check(root,storage,lambda url:(asked.append(url),[])[1])
  self.assertEqual(len(asked),2)
 def test_a_failed_shared_check_fails_for_everyone_waiting_then_clears(self):
  import threading
  root=self.tool('c'*40,'1.40.0');release=threading.Event();started=threading.Event();asked=[]
  def offline(url):asked.append(url);started.set();release.wait(5);raise OSError('offline')
  errors=[]
  def run():
   try:updater.shared_check(root,None,offline)
   except RuntimeError as e:errors.append(str(e))
  threads=[threading.Thread(target=run) for _ in range(2)]
  threads[0].start();self.assertTrue(started.wait(5));threads[1].start()
  import time;time.sleep(0.1);release.set()
  for t in threads:t.join(5)
  self.assertEqual(len(asked),1);self.assertEqual(len(errors),2)
  self.assertTrue(all(e.startswith('Could not reach GitHub: offline') for e in errors))
  # A later check isn't stuck on the failed one, and its newer answer stands.
  self.assertFalse(updater.shared_check(root,None,NONE)['available'])
 def test_a_check_that_waits_too_long_gives_up_without_a_second_request(self):
  import threading
  root=self.tool('c'*40,'1.40.0');release=threading.Event();started=threading.Event();asked=[]
  def slow(url):asked.append(url);started.set();release.wait(5);return []
  leader=threading.Thread(target=lambda:updater.shared_check(root,None,slow));leader.start()
  self.assertTrue(started.wait(5))
  with self.assertRaisesRegex(RuntimeError,'too long'):updater.shared_check(root,None,slow,wait=0.05)
  release.set();leader.join(5)
  self.assertEqual(len(asked),1)
 def test_server_uses_the_shared_check(self):
  text=(Path(updater.__file__).resolve().parent/'server.py').read_text(encoding='utf-8')
  self.assertIn("'/update/check': result=updater.shared_check(ROOT,storage=STORAGE)",text)
if __name__=='__main__':unittest.main()
