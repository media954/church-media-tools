#!/usr/bin/env python3
"""What changed in media954/church-media-tools since the last finished check.

    python .claude/skills/mac-report/sync.py          pull main, then print everything since the checkpoint
    python .claude/skills/mac-report/sync.py --done   move the checkpoint up to now (only after the work is handled)

The checkpoint lives in .claude/check-state.json (local, not committed): the last reviewed commit and the time
issue and Actions activity was last read. Reads GitHub's public API; uses `gh auth token` when it's signed in.
Prints full text of new or changed prompt files' names, issues, comments and failing runs so nothing is skipped.
"""
import json, subprocess, sys, urllib.request
from datetime import datetime, timezone
from pathlib import Path

REPO = 'media954/church-media-tools'
ROOT = Path(__file__).resolve().parents[3]
STATE = ROOT / '.claude' / 'check-state.json'
FIRST = 'a8ab018'  # 1.35.0: the last commit handled before the checkpoint existed


def git(*args):
    return subprocess.run(['git', *args], cwd=ROOT, capture_output=True, text=True, encoding='utf-8').stdout.strip()


def token():
    try:
        return subprocess.run(['gh', 'auth', 'token'], capture_output=True, text=True, timeout=10).stdout.strip()
    except Exception:
        return ''


def api(path, tok):
    req = urllib.request.Request('https://api.github.com/repos/' + REPO + path,
                                 headers={'Accept': 'application/vnd.github+json', 'User-Agent': 'vf-check'})
    if tok:
        req.add_header('Authorization', 'Bearer ' + tok)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def load():
    try:
        return json.loads(STATE.read_text(encoding='utf-8'))
    except Exception:
        return {'commit': FIRST, 'since': None}


def save(state):
    STATE.write_text(json.dumps(state, indent=2) + '\n', encoding='utf-8', newline='\n')


def done():
    state = load()
    state['commit'] = git('rev-parse', 'origin/main')
    state['since'] = state.pop('pending', None) or state.get('since')
    save(state)
    print('Checkpoint:', state['commit'][:7], 'issues since', state['since'])


def sync():
    state = load()
    started = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    git('fetch', '-q', 'origin', 'main')
    ahead = git('rev-list', '--count', 'origin/main..HEAD')
    pulled = git('pull', '-q', '--rebase' if ahead != '0' else '--ff-only', 'origin', 'main')
    base, head = state['commit'], git('rev-parse', 'origin/main')
    print(f'# Since {base[:7]} (checkpoint) to {head[:7]}  pull: {pulled or "ok"}')

    log = git('log', '--format=%h %an: %s', f'{base}..{head}')
    print('\n## Commits\n' + (log or '(none)'))
    files = [l.split('\t') for l in git('diff', '--name-status', base, head).splitlines() if l]
    prompts = [f for f in files if f[-1].startswith('docs/claude-prompts/')]
    other = [f for f in files if f not in prompts]
    print('\n## Prompt files (read each in full)')
    print('\n'.join(f'{f[0]}  {f[-1]}' for f in prompts) or '(none)')
    print('\n## Other changed files')
    print('\n'.join(f'{f[0]}  {f[-1]}' for f in other) or '(none)')
    rm = [f for f in files if f[-1] == 'docs/VF-MEDIA-ROADMAP.md']
    print('\nRoadmap docs/VF-MEDIA-ROADMAP.md:', 'CHANGED, read it' if rm else 'unchanged (read its open items anyway)')

    tok, since = token(), state.get('since')
    print('\n## GitHub (' + ('signed in' if tok else 'public read; run `gh auth login` to write') + ')')
    try:
        q = f'?state=all&per_page=100&since={since}' if since else '?state=open&per_page=100'
        issues = api('/issues' + q, tok)
        if not issues:
            print('Issues: no activity')
        for i in issues:
            kind = 'PR' if 'pull_request' in i else 'Issue'
            new = not since or i['created_at'] >= since
            print(f"\n### {kind} #{i['number']} [{i['state']}] {i['title']}  ({'new' if new else 'updated'} "
                  f"{i['updated_at']}, {i['comments']} comments) {i['html_url']}")
            if new and i.get('body'):
                print(i['body'].strip())
            if i['comments']:
                for c in api(f"/issues/{i['number']}/comments?per_page=100" + (f'&since={since}' if since else ''), tok):
                    print(f"\n-- {c['user']['login']} {c['created_at']}:\n{c['body'].strip()}")
            if since:
                for e in api(f"/issues/{i['number']}/events?per_page=100", tok):
                    if e['event'] in ('reopened', 'closed', 'labeled') and e['created_at'] >= since:
                        print(f"-- event: {e['event']} {e['created_at']}")
        runs = api('/actions/runs?per_page=30' + (f'&created=>={since}' if since else ''), tok)['workflow_runs']
        print('\n## Actions\n' + ('\n'.join(
            f"{r['name']}: {r['status']}/{r['conclusion']} on {r['head_sha'][:7]} {r['html_url']}" for r in runs)
            or '(no runs)'))
        bad = [r for r in runs if r['conclusion'] in ('failure', 'timed_out', 'startup_failure')]
        if bad:
            print('FAILED runs: read their logs (`gh run view <id> --log-failed`):', ' '.join(str(r['id']) for r in bad))
    except Exception as err:
        print('GitHub API failed:', err, '(nothing is skipped: the checkpoint only moves with --done)')

    state['pending'] = started
    save(state)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    done() if '--done' in sys.argv else sync()
