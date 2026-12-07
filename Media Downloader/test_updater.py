import json,shlex,tempfile,unittest,zipfile
from pathlib import Path,PurePosixPath
import updater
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
  latest=updater.latest(fetch)
  self.assertEqual(seen,['https://api.github.com/repos/media954/church-media-tools/commits/main'])
  self.assertEqual(latest,{'sha':'a'*40,'short':'aaaaaaa','date':'2026-12-07T10:00:00Z','message':'Add lyrics page'})
 def test_latest_network_error(self):
  def fetch(url):raise OSError('offline')
  with self.assertRaisesRegex(RuntimeError,'^Could not reach GitHub: offline'):updater.latest(fetch)
 def test_latest_bad_reply(self):
  with self.assertRaisesRegex(RuntimeError,'^Could not reach GitHub'):updater.latest(lambda url:{'message':'API rate limit exceeded'})
 def test_check_dev_mode(self):
  root=self.base/'repo'/'Media Downloader';root.mkdir(parents=True)
  result=updater.check(root,lambda url:COMMIT)
  self.assertEqual(result['current'],'Development');self.assertFalse(result['can_update'])
  self.assertIn('installed app',result['reason'])
 def test_check_up_to_date_and_available(self):
  root=self.tool('a'*40)
  result=updater.check(root,lambda url:COMMIT);self.assertFalse(result['available']);self.assertTrue(result['can_update']);self.assertEqual(result['current'],'aaaaaaa')
  (root/'build-info.json').write_text(json.dumps({'commit':'b'*40}))
  self.assertTrue(updater.check(root,lambda url:COMMIT)['available'])
 def test_check_unknown_build_offers_update(self):
  self.assertTrue(updater.check(self.tool(),lambda url:COMMIT)['available'])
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
  self.assertIn('Permission denied',updater.check(root,lambda url:COMMIT,storage)['last_error'])
  self.assertEqual(updater.check(root,lambda url:COMMIT,storage)['last_error'],'')
 def test_app_bundle(self):
  self.assertEqual(updater.app_bundle(self.tool()),self.base/'Media Tools.app')
  self.assertIsNone(updater.app_bundle(self.base/'repo'/'Media Downloader'))
 def test_build_info_missing(self):
  self.assertEqual(updater.build_info(self.base)['commit'],None)
if __name__=='__main__':unittest.main()
