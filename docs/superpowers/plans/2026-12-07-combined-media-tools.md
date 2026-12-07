# Combined Media Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge Prepare Lyrics into the Media Downloader app as one standalone "Media Tools" app, with a click-to-update feature that rebuilds the app from GitHub `main`.

**Architecture:** The existing local Python server (`server.py`) gains two focused modules: `lyrics.py` for lyric jobs and setup, and `updater.py` for checking, downloading, building and swapping. Both plug into the server's existing single-job runner. The web UI gets a Prepare lyrics page and an Updates panel in a new `tools.js`. `App.swift` gains file-picker and quit-for-update messages. `build_app.py` learns to reuse binaries from an installed app and to stamp the build commit.

**Tech Stack:** Python 3.12 stdlib (http.server, zipfile, urllib, subprocess), Swift/Cocoa/WebKit, vanilla JS/CSS, zsh for the swap helper.

**Spec:** `docs/superpowers/specs/2026-12-07-combined-media-tools-design.md`

## Global Constraints

- Apple silicon macOS 13+ only. The code is edited on Windows, so tests that need macOS tools (ffmpeg, swiftc, `open`) run on the Mac only.
- App display name: **Media Tools**. `CFBundleIdentifier` stays `ca.victoryfaith.media-downloader.redesign`. The storage folder stays `~/Library/Application Support/Victory Faith Media Downloader`.
- Repository: `media954/church-media-tools`, branch `main`. Check URL: `https://api.github.com/repos/media954/church-media-tools/commits/main`. Archive URL: `https://codeload.github.com/media954/church-media-tools/zip/<sha>`.
- Lyrics defaults inside the app: venv `<STORAGE>/lyrics/venv`, models `<STORAGE>/lyrics/models`, output `<download destination>/Lyrics`.
- Reading lead must be within 0–5 seconds, default 0.5. Modes are `original` (default) and `timing-trial`.
- Only one job runs at a time: download, lyrics, lyrics-setup or update.
- Update checks happen only when the user clicks. Keep exactly one previous app in `<STORAGE>/updates/previous/`.
- The existing `.command` launchers and repo-relative paths must keep working when no `VF_LYRICS_*` variables are set.

## Review Focus

- A GitHub zip entry with `..` or an absolute path must be refused, with nothing written outside the extract folder (tested in Task 3).
- No network, or a GitHub API error such as a 403 rate limit, must produce "Could not reach GitHub: …" and leave the app unchanged (tested in Task 3).
- A file path with spaces, quotes or non-ASCII characters (song titles) must reach `prepare_lyrics.py` unchanged as a single argument, with no shell (tested in Task 2).
- Starting lyrics while a download is running, or the reverse, must be refused with the existing "Wait for the current job" message (tested in Task 2).
- An app path containing spaces or a quote must still be swapped correctly by the zsh helper, with every path quoted using `shlex.quote` (tested in Task 3).

---

### Task 1: Configurable lyric script paths and progress markers

**Files:**
- Create: `Lyric Tools/lyric_paths.py`
- Modify: `Lyric Tools/prepare_lyrics.py`, `Lyric Tools/transcribe.py`, `Lyric Tools/timing_refine.py:11-12,165`, `scripts/fetch_models.py`
- Test: `Lyric Tools/Developer Tests/test_lyric_paths.py`

**Interfaces:**
- Produces, in `lyric_paths.py`: `models_dir() -> Path` (env `VF_LYRICS_MODELS`, else `<Lyric Tools>/models`), `bin_dir() -> Path` (env `VF_LYRICS_BIN`, else `<Lyric Tools>/.venv/bin`), `ffmpeg() -> Path` (`bin_dir()/'ffmpeg'`), `output_root() -> Path` (env `VF_LYRICS_OUTPUT`, else `<Lyric Tools>/Transcripts`).
- Produces, as stdout protocol of `prepare_lyrics.py`: lines `VFSTAGE <text>` before each phase (`Reading recording`, `Transcribing`, `Aligning timing`, `Grouping lyrics`), and a final line `VFRESULT {"folder": str, "srt": str, "screens": int}`.
- Produces: `scripts/fetch_models.py [target_dir]`. The optional first argument overrides the models folder.

- [ ] **Step 1: Write failing tests** `test_defaults_are_repo_relative` (with the env vars unset, `models_dir()` ends with `Lyric Tools/models` and `output_root()` ends with `Lyric Tools/Transcripts`), and `test_env_overrides` (set all three env vars to temp dirs, then assert each function returns them and `ffmpeg() == Path(bin)/'ffmpeg'`). Import by adding the `Lyric Tools` folder to `sys.path`, the same way the existing tests do.
- [ ] **Step 2: Run** `"Lyric Tools/.venv/bin/python" -m unittest "Lyric Tools/Developer Tests/test_lyric_paths.py"`. Expect FAIL (no module).
- [ ] **Step 3: Implement `lyric_paths.py`.** Read the env vars at call time, not at import.
- [ ] **Step 4: Swap the hard-coded paths.**
  - `transcribe.py` uses `bin_dir()` for the `PATH` prepend and `models_dir()/'whisper-large-v3'`.
  - `timing_refine.py` uses `models_dir()/'wav2vec2-base-960h'` and `ffmpeg()`.
  - `prepare_lyrics.py` uses `ffmpeg()` in `audio_duration` and `output_root()` for the output folder.
  - `prepare_lyrics.py` prints the `VFSTAGE`/`VFRESULT` lines with `flush=True` and keeps its existing human-readable prints.
  - `fetch_models.py` takes the optional `sys.argv[1]` target.
- [ ] **Step 5: Run** all Lyric Tools tests: `"Lyric Tools/.venv/bin/python" -m unittest discover -s "Lyric Tools/Developer Tests"`. Expect PASS.
- [ ] **Step 6: Commit** `feat(lyrics): configurable paths and progress markers`.

### Task 2: Lyrics backend in the app server

**Files:**
- Create: `Media Downloader/lyrics.py`
- Modify: `Media Downloader/server.py` (the `run()` line parsing, `Handler.do_GET`/`do_POST`, and `ASSET_TYPES`)
- Test: `Media Downloader/test_lyrics.py`

**Interfaces:**
- Consumes: the Task 1 stdout protocol and env var names.
- Produces, in `lyrics.py`:
  - `paths(root: Path, storage: Path, destination: Path, bundled: bool) -> dict` with keys `python`, `scripts`, `env`, `models`, `output`, `bin`, `requirements`.
    - Bundled: `scripts = root/'lyrics'`, `env = storage/'lyrics'/'venv'`, `models = storage/'lyrics'/'models'`, `output = destination/'Lyrics'`, `bin = root/'bin'`.
    - Dev: `scripts = root.parent/'Lyric Tools'`, `env = scripts/'.venv'`, `models = scripts/'models'`, `output = scripts/'Transcripts'`, `bin = env/'bin'`.
    - `python = env/'bin'/'python'`.
  - `status(p: dict, machine: str) -> dict` returns `{'state': 'unsupported'|'needs-setup'|'needs-update'|'ready', 'message': str}`.
    - `unsupported` when `machine != 'arm64'`.
    - `needs-setup` when the python or `models/whisper-large-v3/weights.npz` is missing.
    - `needs-update` when `env/'.requirements-sha256'` doesn't match the sha256 of `requirements`.
  - `command(p: dict, source: str, mode: str, lead) -> list[str]` validates and returns `[python, scripts/'prepare_lyrics.py', source, '--mode', mode, '--lead', str(lead)]`. It raises `ValueError` for a missing file, a bad mode, a lead that isn't finite, or a lead outside 0–5.
  - `environment(p: dict) -> dict` returns `os.environ` plus `VF_LYRICS_MODELS`, `VF_LYRICS_BIN`, `VF_LYRICS_OUTPUT` and `PATH` with `bin` prepended.
  - `prepare(job, req, run, p)` and `setup(job, req, run, p, base_python)`. `setup` creates the venv with `base_python -m venv`, pip-installs requirements, runs `fetch_models.py <models>` and then writes the requirements hash.
- Produces, in `server.py`:
  - `run(job, args, env=ENV)`: an `env` parameter, plus recognising `VFSTAGE ` (sets `job['stage']`) and `VFRESULT ` (sets `job['result']` from the JSON and `job['file'] = srt`).
  - Endpoints: `GET /lyrics/status` returns `status()` plus `recent` (up to 7 history files that still exist). `POST /lyrics` with `{source, mode, lead}` and `POST /lyrics/setup` both start jobs through `start_job`.
  - `/folder` already allows any `job['file']`.
  - `POST /lyrics/scripts` runs `open -R` on `<scripts>/Import Editable Lyrics.jsx` to reveal the After Effects scripts.

- [ ] **Step 1: Write failing tests in `test_lyrics.py`.**
  - `test_paths_bundled_and_dev`: assert the exact folders above for both modes.
  - `test_status_states`: use a temp layout. A non-`arm64` machine gives `unsupported`, a missing weights file gives `needs-setup`, a stale hash gives `needs-update`, and matching files give `ready`.
  - `test_command_keeps_path_as_one_argument`: the source `"/tmp/It's “Grace” – Live.mp3"` (create it as a temp file) appears unchanged as element 2.
  - `test_command_rejects`: a missing file, mode `fast`, lead `-1`, lead `6` and lead `nan` each raise `ValueError`.
  - `test_environment_sets_paths`: the three `VF_LYRICS_*` keys equal the `p` values.
  - `test_second_job_refused`: start a job with `server.start_job` whose fn blocks on a `threading.Event`, then assert a second `start_job` raises `ValueError('Wait for the current job or cancel it first.')`.
- [ ] **Step 2: Run** `"Media Downloader/.venv/bin/python" -m unittest "Media Downloader/test_lyrics.py"`. Expect FAIL.
- [ ] **Step 3: Implement `lyrics.py` and the server changes.**
  - Bundled means `ROOT.name == 'tool'` and `ROOT.parent.name == 'Resources'`.
  - `base_python` is `sys.executable`.
  - `prepare` gets `destination()` at job start.
  - Lyrics jobs pass `env=lyrics.environment(p)` to `run`.
  - The cancel path is unchanged.
- [ ] **Step 4: Run** both `test_lyrics.py` and the existing `test_downloader.py`. Expect PASS.
- [ ] **Step 5: Commit** `feat(app): lyrics jobs and setup in server`.

### Task 3: Updater module and endpoints

**Files:**
- Create: `Media Downloader/updater.py`
- Modify: `Media Downloader/server.py` (endpoints)
- Test: `Media Downloader/test_updater.py`

**Interfaces:**
- Produces, in `updater.py`:
  - `REPO = 'media954/church-media-tools'`, `BRANCH = 'main'`.
  - `app_bundle(root: Path) -> Path | None` returns the `.app` that is `root.parents[2]` when bundled, else `None`.
  - `build_info(root: Path) -> dict` reads `root/'build-info.json'`, or returns `{'commit': None}` if it's missing.
  - `latest(fetch=urlopen_json) -> dict` returns `{'sha', 'short', 'date', 'message'}`. It wraps any `OSError` or `ValueError` as `RuntimeError('Could not reach GitHub: <detail>')`.
  - `check(root, fetch=urlopen_json) -> dict` returns `{'current': short|'Development', 'latest': {...}, 'available': bool, 'can_update': bool, 'reason': str}`. `can_update` is false outside a bundle, with the reason "Updates work in the installed app, not the development launcher."
  - `safe_extract(zip_path: Path, dest: Path) -> Path` extracts and returns the single top-level folder. It raises `ValueError('Unsafe path in update archive')` for absolute paths or `..` entries before writing anything.
  - `swap_script(pid: int, old_app: Path, new_app: Path, backup_dir: Path) -> str` returns a zsh script. Every path goes through `shlex.quote`. The script waits while `kill -0 pid`, does `rm -rf` of the backup's old content, moves old to backup and new to old, and on failure moves the backup back. Then it runs `open` on the app.
  - `update(job, req, run, root, storage)` is the job. It runs check, downloads to `storage/'updates'/sha/'source.zip'`, then `safe_extract`, then `xcrun --find swiftc` (on failure: "Install Apple's command line tools: open Terminal and run xcode-select --install, then try again."), builds with `build_app.py` (args from the spec section 4.3), verifies (executable, `tool/server.py`, build-info sha, `codesign --verify --deep --strict`), and writes `swap.zsh`. It sets `job['result'] = {'ready': True, 'sha': short}` and `job['swap'] = str(script_path)`.
  - `launch_swap(script: Path)` uses `Popen(['/bin/zsh', script], start_new_session=True)`.
- Produces, in `server.py`: `POST /update/check` returns `check()`. `POST /update` starts the `update` job. `POST /update/restart` launches the swap of the finished update job named in `{job}`, then returns `{'ok': True}`. The UI then asks Swift to quit.

- [ ] **Step 1: Write failing tests in `test_updater.py`.**
  - `test_latest_parses` uses a fake fetch returning a GitHub-like dict.
  - `test_latest_network_error`: the fake raises `OSError('offline')`, and the result is `RuntimeError` whose text starts with "Could not reach GitHub".
  - `test_check_dev_mode`: a temp root without a bundle gives `can_update` False and `current == 'Development'`.
  - `test_check_up_to_date_and_available`: build-info sha equal to latest gives `available` False, and a different sha gives True.
  - `test_safe_extract_rejects_traversal`: a zip with `../evil.txt` raises `ValueError`, and `evil.txt` doesn't exist next to `dest`.
  - `test_safe_extract_returns_top_folder`.
  - `test_swap_script_quotes_paths`: an app path `/Applications/Media Tools'.app` appears in the script only in `shlex.quote` form.
  - `test_app_bundle`: `/A/Media Tools.app/Contents/Resources/tool` gives `/A/Media Tools.app`.
- [ ] **Step 2: Run** `"Media Downloader/.venv/bin/python" -m unittest "Media Downloader/test_updater.py"`. Expect FAIL.
- [ ] **Step 3: Implement `updater.py` and the endpoints.** `urlopen_json` uses `urllib.request` with `User-Agent: media-tools-updater`, `Accept: application/vnd.github+json` and a 15 s timeout. Downloads use a 120 s timeout and write in chunks.
- [ ] **Step 4: Run** `test_updater.py` and the other tests. Expect PASS.
- [ ] **Step 5: Commit** `feat(app): GitHub update check, build and swap`.

### Task 4: Build script for the combined app

**Files:**
- Modify: `Media Downloader/build_app.py`
- Test: manual on the Mac (Step 3)

**Interfaces:**
- Consumes: the Task 3 build arguments.
- Produces: the CLI `build_app.py --output APP (--runtime-dir D | --runtime-from APP) [--deps-from APP] [--commit SHA]`. The bundle contains:
  - `tool/{server.py,lyrics.py,updater.py,index.html,assets,bin,vendor,requirements.txt,build-info.json}`
  - `tool/lyrics/{*.py from Lyric Tools, *.jsx, requirements.txt, fetch_models.py}`
  - `Info.plist` `CFBundleName`/`CFBundleDisplayName` = `Media Tools`, with the identifier unchanged.

- [ ] **Step 1: Implement.**
  - `--deps-from` copies `Contents/Resources/tool/bin` and `tool/vendor` from that app.
  - If that app's `tool/requirements.txt` differs from the source's, reinstall vendor: `<runtime>/bin/python3 -m pip install --target <new vendor> -r requirements.txt`.
  - The commit is `--commit`, else `git -C <repo> rev-parse HEAD`, else `None`.
  - `build-info.json` is `{'commit', 'built': UTC ISO, 'repository': 'media954/church-media-tools'}`.
  - Copy `bin` with `symlinks=False`, as today.
- [ ] **Step 2: Commit** `feat(build): bundle lyrics, reuse deps, stamp commit`.
- [ ] **Step 3: Verify on the Mac.** Build from a clone with `--runtime-from` an old app. Expect the printed path, `tool/build-info.json` with the HEAD sha, and `codesign --verify` passing.

### Task 5: Native shell messages

**Files:**
- Modify: `Media Downloader/App.swift`

**Interfaces:**
- Produces two WebKit message handlers. Both apply the same main-frame and `127.0.0.1` check as `chooseFolder`.
  - `chooseFile`: an `NSOpenPanel` for files only, with `allowedContentTypes` `.audio` and `.movie`. It calls `window.fileChosen(<json path>)`.
  - `quitForUpdate`: calls `NSApp.terminate(nil)`. The terminate check already asks about active jobs.
- Rename the user-visible strings "Media Downloader" to "Media Tools": the menu Quit item, the window title and the startup error title.

- [ ] **Step 1: Implement.** Add `import UniformTypeIdentifiers`.
- [ ] **Step 2: Commit** `feat(app): file picker and quit-for-update messages`.
- [ ] **Step 3: Verify on the Mac** as part of the Task 4 build. The app compiles, opens, and Choose file shows the panel.

### Task 6: Combined interface

**Files:**
- Create: `Media Downloader/assets/tools.js` (lyrics page, hand-off and updates panel)
- Modify: `Media Downloader/index.html`, `Media Downloader/assets/interface.js` (the `tab()` names, a post-download hand-off hook, `window.downloadActive`), `Media Downloader/assets/interface.css`, and `server.py`'s `ASSET_TYPES` (add `tools.js`)

**Interfaces:**
- Consumes: the Task 2 and Task 3 endpoints, the `window.fileChosen` callback and the `chooseFile`/`quitForUpdate` messages.
- Produces:
  - `interface.js` exposes `window.vf = {api, tab, show, fail, time, lock, watch, reveal, refreshHistory}` for `tools.js`.
  - `tab()` accepts `'lyrics'` and `'updates'`.
  - After a successful download, `interface.js` calls `window.vf.onDownloaded?.(file)`. `tools.js` shows **Prepare lyrics from this** next to Show in Finder, which opens the lyrics tab with that file preselected.

- [ ] **Step 1: Markup.**
  - Sidebar nav: **Prepare lyrics** (`data-tab="lyrics"`) between New download and History.
  - Footer: **Check for updates** (`data-tab="updates"`) and `<small id="versionLine">`.
  - `#lyricsTab` contains the recording row (path display, **Choose file…**, recent list), a mode select (Original, Timing trial), a lead input (default `0.5`, step `0.1`, min 0, max 5), a status line, a **Show After Effects scripts** link (`POST /lyrics/scripts`), the **Set up lyrics** / **Start** button, and its own job footer with progress, message, elapsed, Cancel, Show in Finder and a Details log.
  - `#updatesTab` contains the current version, a **Check for updates** button, the result text, **Update now**, **Restart to finish updating**, and a Details log.
  - The title and brand text become "Media Tools".
- [ ] **Step 2: `tools.js` behaviour.**
  - Opening the lyrics tab fetches `/lyrics/status` and maps the state to button text: `ready` gives Start, `needs-setup` gives Set up lyrics, `needs-update` gives Update lyrics setup, and `unsupported` gives a disabled button plus a message.
  - Jobs run through `vf.watch`, with `lock` during the run.
  - When done, the message reads "Ready: <screens> lyric screens. Review wording and timing before Sunday." and **Show in Finder** reveals the SRT.
  - The updates tab runs the check, Update now, the job and then the restart sequence. The restart calls `/update/restart`, then `webkit.messageHandlers.quitForUpdate.postMessage({})`, or in browser dev mode shows "Quit and reopen the app."
  - The version line is filled from `initialState.build`, which the server adds to its bootstrap JSON as `build_info()`.
- [ ] **Step 3: Styling.** Reuse the existing `.field`, `.job-footer`, `.nav-item`, `.primary` and `.history-item` classes. Add only the layout rules that are needed.
- [ ] **Step 4: Verify on the Mac or in dev mode.** Run `Media Downloader.command`, then check that the tabs switch, the lyrics status shows, a lyrics job runs on a short MP3, and the updates tab says it's disabled in development.
- [ ] **Step 5: Commit** `feat(ui): lyrics page, download hand-off, updates panel`.

### Task 7: Docs

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Update the README.**
  - It's now one app, Media Tools.
  - First-time lyrics setup happens inside the app.
  - How updates work: they need the Xcode command-line tools and a public repo, and they keep one backup in `~/Library/Application Support/Victory Faith Media Downloader/updates/previous`.
  - The build command now accepts `--deps-from`.
  - The dev launchers are unchanged, and the new test files are added to the check commands.
- [ ] **Step 2: Commit** `docs: combined app and updater`.
