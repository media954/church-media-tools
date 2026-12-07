# Combined Media Tools app with self-update — design

Date: 2026-12-07

## Intent

The church media team has two separate tools: the **Media Downloader** (a native Mac app with a web interface and a Python backend) and **Prepare Lyrics** (a terminal script that pops up AppleScript dialogs). The goal is one Mac app that does both, plus a way to update the installed app from GitHub without rebuilding it by hand.

The code is edited on a Windows PC and pushed to GitHub. The app is only ever built and run on Apple silicon Macs.

## Goals

- One app, one window: downloading and lyric preparation both live in the existing downloader interface.
- Downloads hand off to lyrics: a finished download can go straight into Prepare Lyrics.
- **Check for updates** in the app compares the installed build with the latest `main` on GitHub, then downloads, rebuilds, swaps in and relaunches the new app.
- The app stays **standalone**. The user picked this over running from a Git checkout, so the `.app` keeps its own copy of the code and its Python runtime.

## Non-goals

- Windows support.
- Auto-updating with no click, or background checks while downloads are running.
- Notarisation or distribution outside the team's own Macs. The app keeps its local ad-hoc signature.
- Changing how lyric grouping or timing works.

## Anti-goals (failure even if it "works")

- An update that leaves the Mac with no working app. The old app must stay in place until the new one is built and verified.
- Updates that re-download gigabytes of Whisper models or Python packages every time.
- Breaking the existing `.command` development launchers.

## Constraints found in the code

- `build_app.py` builds the bundle by copying `server.py`, `index.html`, `assets/`, `bin/` (ffmpeg, ffprobe, node) and `vendor/` (yt-dlp), plus a relocatable Python 3.12. It compiles `App.swift` with `swiftc` and signs ad hoc. Rebuilding on the Mac needs the Xcode command-line tools.
- `bin/` and `vendor/` are git-ignored, so a fresh GitHub download doesn't include them. They have to come from the installed app, or be reinstalled.
- The lyrics stack (mlx-whisper, torch, transformers) and its two models (about 3.5 GB) need Apple silicon.
- `prepare_lyrics.py` currently assumes its venv, models and `Transcripts/` folder sit next to it in the repo.
- The repo is public now. If it goes private again, the update check needs a GitHub login, and that's out of scope here (see What's left to the builder).

## Approaches considered

1. **Run from the GitHub folder.** The app is a thin launcher for a checkout, and updating is `git pull`. It's simplest, but the app depends on a checkout. *Rejected by the user*, who prefers a standalone app.
2. **Standalone app that rebuilds itself (chosen).** The app downloads the new source, runs that source's own `build_app.py` with its current runtime and binaries, then swaps the result in. It stays self-contained, and updates take about a minute.
3. **Prebuilt releases on GitHub.** A Mac builds and uploads a release `.app`, and others download it. That needs a release step on a Mac every time and signing or quarantine handling. It's too much process for a two-person team.

## Design

### 1. Combined interface

- In the sidebar, **New download**, **Prepare lyrics** (new) and **History** are nav items. The footer holds **Appearance**, **Check for updates** (new) and the version line, with the short commit and build date.
- App and window name: **Media Tools**. The bundle identifier stays the same, so preferences and history carry over.
- The **Prepare lyrics** page has:
  - **Recording**: a **Choose file…** button (native open panel through a new `chooseFile` WebKit message, with a text-path prompt as fallback in browser dev mode), plus a short list of recent downloads you can pick from.
  - **Mode**: Original (default) or Timing trial, using the same wording as the old dialog.
  - **Reading lead**: seconds, default 0.5, range 0–5.
  - **Start**, with the same job footer the downloader uses: stage text, indeterminate progress, elapsed time, Cancel, and a Details log.
  - When it finishes, **Show in Finder** reveals the output folder, and the message names `IMPORT - Grouped Lyrics.srt` and reminds the user to review it.
- After a download finishes, a **Prepare lyrics from this** button appears next to Show in Finder. It opens the lyrics page with that file selected.
- If lyrics aren't set up yet, the page shows **Set up lyrics** instead of Start. Setup installs the Python packages and models and shows progress in the same footer. On an Intel Mac, the page says lyrics need Apple silicon.

### 2. Lyrics backend

- The server gets job types `lyrics` and `lyrics-setup`, running through the existing single-job `start_job`. Only one job runs at a time, whether it's a download or lyrics.
- `lyrics` runs `prepare_lyrics.py` as a subprocess with the lyrics venv's Python. `prepare_lyrics.py` gains a final machine-readable line, `VFRESULT {"folder": ..., "srt": ..., "screens": n}`. Its existing printed lines become stage text.
- Lyric scripts read their locations from environment variables, falling back to today's repo-relative paths so the `.command` flow is unchanged:
  - `VF_LYRICS_ENV`: the lyrics venv. App default: `~/Library/Application Support/Victory Faith Media Downloader/lyrics/venv`.
  - `VF_LYRICS_MODELS`: the models folder. App default: `…/lyrics/models`.
  - `VF_LYRICS_OUTPUT`: where transcript folders go. App default: a `Lyrics` folder inside the user's chosen download destination.
  - ffmpeg comes from the app's bundled `bin/`, added to `PATH`.
- `lyrics-setup` creates the venv with the bundled Python, installs `requirements.txt` (bundled in the app as `tool/lyrics/requirements.txt`), and runs `fetch_models.py` with a target folder argument. It can be re-run after an interruption. It records the installed requirements hash, so a later update that changes the lyric requirements shows **Update lyrics setup** instead of Start.
- The lyric scripts and After Effects `.jsx` files are copied into the bundle at `tool/lyrics/`. The JSX files are also reachable from a **Show After Effects scripts** link on the lyrics page.

### 3. Build info

- `build_app.py` writes `tool/build-info.json` with `commit` (from `git rev-parse HEAD`, or the `--commit` argument the updater passes), `built` (ISO time) and `repository: media954/church-media-tools`.
- `build_app.py` gets `--deps-from APP`, which copies `tool/bin` and `tool/vendor` from an existing app instead of the source folder. If the new `Media Downloader/requirements.txt` differs from the copy saved in the old app, it reinstalls `vendor` with `pip install --target` using the runtime's Python.
- The build copies `Lyric Tools/*.py`, `*.jsx`, `requirements.txt` and `scripts/fetch_models.py` into `tool/lyrics/`.

### 4. Updater

All the work runs in the server as one job, `update`:

1. **Check**: `GET https://api.github.com/repos/media954/church-media-tools/commits/main` gets the latest SHA, which is compared with `build-info.json`. The UI shows "Up to date" or "Update available (abc1234, date, message)" with an **Update now** button. This step is also an endpoint the UI calls when the user opens **Check for updates**, never automatically.
2. **Download**: `https://codeload.github.com/media954/church-media-tools/zip/<sha>` goes into `…/Application Support/…/updates/<sha>/`, and is then extracted with Python's `zipfile` while rejecting unsafe paths.
3. **Build**: the job runs `<source>/Media Downloader/build_app.py --output updates/<sha>/Media Tools.app --runtime-from <current app> --deps-from <current app> --commit <sha>` using the bundled Python. If `swiftc` is missing (checked with `xcrun --find swiftc`), it stops with a message telling the user to run `xcode-select --install`.
4. **Verify**: the job checks that the new bundle has its executable, `tool/server.py` and `build-info.json` with the expected SHA, then runs `codesign --verify`.
5. **Swap**: the job writes a small zsh script to the updates folder and launches it detached. The script waits for the app's process ID to exit, moves the old app to `updates/previous/`, keeping one backup, moves the new app to the old path, and `open`s it. The UI then shows **Restart to finish updating**, which sends a `quitForUpdate` message to Swift, which terminates normally. If the app runs outside a bundle (dev launcher), the update steps are disabled with a note.
6. **Failure handling**: any failure before the swap leaves the current app untouched and shows the build log in Details. If the swap script fails, it moves the backup back.

### 5. Development mode

The `.command` launchers keep working. When the server isn't inside a `.app`, `build-info.json` is missing, so the version line reads "Development". Lyrics use the repo's `Lyric Tools/.venv` and `models/` exactly as today, and the update buttons are disabled.

## Calls I made (the user can override)

- App renamed to **Media Tools**, with the bundle identifier kept.
- Lyric outputs go to `<download folder>/Lyrics/` instead of inside the app.
- The lyrics stack and models live in Application Support, outside the bundle, so updates are fast.
- Updates are only checked when the user clicks, never on launch.
- One previous app version is kept as a backup.

## What's left to the builder

- Exact UI copy and styling, matching the existing look.
- If the repo goes private again, the update check needs a token. That's out of scope for now, and the update page will say "Could not reach GitHub" with the error.
