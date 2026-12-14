# Victory Faith Church Media Tools

**Media Tools** is one Mac app that downloads videos and makes timed captions for After Effects. It updates itself from this GitHub repository.

## Install on a Mac (first time)

Use an Apple silicon Mac. Captions need Apple silicon; downloading also works on Intel Macs.

1. Install the Xcode command line tools by running `xcode-select --install` in Terminal. They're needed to build the app and to install updates later.
2. With Homebrew installed, install the prerequisites:

   ```sh
   brew install python@3.12 ffmpeg node
   ```

3. Clone this repository (GitHub Desktop: **File → Clone Repository → media954/church-media-tools**), then from the clone run:

   ```sh
   zsh scripts/setup-downloader.zsh
   ```

4. Build the app. The build needs a relocatable standalone **Python 3.12** to bundle. An existing Media Downloader or Media Tools app can supply it:

   ```sh
   cd "Media Downloader"
   python3.12 build_app.py --output "../dist/Media Tools.app" --runtime-from "/Applications/Media Downloader.app"
   ```

   On a fresh Mac, a standalone CPython 3.12 works instead. With `uv` installed, run this from the repository root:

   ```sh
   uv python install 3.12
   runtime_python="$(uv python find --managed-python --no-project 3.12)"
   runtime_root="$("$runtime_python" -c 'import sys; print(sys.base_prefix)')"
   python3.12 "Media Downloader/build_app.py" --output "dist/Media Tools.app" --runtime-dir "$runtime_root"
   ```

5. Move `Media Tools.app` to **Applications** and open it. Your old Media Downloader settings and history carry over.

## Using the app

See [release notes](CHANGELOG.md) for interface changes and setup findings.

- **Download**: paste a YouTube, TikTok, Instagram or Facebook link, choose the format and an optional section, then download. The preview shows the video's thumbnail. **Export options** is open below it to change the format, quality, subtitles, destination or **Even out volume**. While downloading, the status line says what is happening (which track, how much, how fast). Paste several links together to download them one after another. When the file is audio or video, **Use this download for captions** sends it straight to the Captions page.
- **Settings › Downloading**: **Update download engine** gets the newest yt-dlp without rebuilding the app (it also checks weekly). **Sign in with your browser** lets private or members-only videos download.
- **Captions** (for songs, sermons or any recording): choose a recording with **Use latest download**, **Choose file…**, Recent, or by dropping it on the page. Pick what to **Make it from**, set **Show early by** with the − and + buttons (0 s by default), then press **Make captions**.
  - **How many words each caption shows is chosen in Premiere**, in the **Import Styled Captions** panel, from the full word times in the run's Premiere file; the same file can be imported again at another setting. The SRT for other editors groups up to 4 words. Subtitles timed only by whole sentences keep those sentences; **Generate word timings for this excerpt** transcribes on the Mac instead. For the SRT, the font, colours and box are set in Premiere: see [docs/premiere-caption-styles.md](docs/premiere-caption-styles.md), or use the **Import Styled Captions** Premiere plugin, which places styled, editable text graphics from the SRT or transcript in one step: see [docs/premiere-styled-captions.md](docs/premiere-styled-captions.md).
  - **Make it from** offers the subtitles saved with the download, YouTube's uploaded or automatic tracks, or **Transcribe on this Mac (Whisper)**. YouTube tracks are quick and need no setup.
  - Whisper needs a one-time setup the first time (the button says **Set up transcribing**). It installs the speech-recognition packages and downloads the Whisper model, about 3.5 GB in all. Keep the app open until it finishes.
  - Each run is saved in the recording's folder under `Captions/Run 001`, `Run 002` and so on. Each run holds three files, named by purpose: **`01 - PREMIERE CAPTIONS - <title>.json`** (choose it in the Premiere *Import Styled Captions* panel; **Show Premiere caption file** on the finished screen selects it, and **Other files** has the SRT, the transcript for shorts and the run's folder), **`02 - CAPTIONS SRT - <title>.srt`** for any editor, and **`03 - SEND FOR SHORTS - <title>.json`**, the same transcript to send to whoever picks short clips (it has the times, and the times in the original video for an excerpt). The finished screen says whether the run has word timings or whole-caption timing. Runs made before 1.13.0 keep their old names (`<title> - SEND FOR SHORTS.json`, `<title> - Captions.srt`) and still work everywhere. Import the SRT into your editor; in After Effects use *Import Editable Lyrics.jsx* (in the app's `tool/lyrics` folder). Review wording and timing before use.
- **Check for updates** compares the app with the latest version on GitHub.
  - **Update now** downloads that version and builds a new copy of the app using this app's own Python, FFmpeg and Node, then checks it.
  - When the new copy is ready, the app restarts by itself: it quits, swaps in the new copy and reopens once. If a download or captions job is running, it waits for that to finish first and says so.
  - If anything fails before the swap, the current app is left unchanged.
  - The previous version is kept in `~/Library/Application Support/Victory Faith Media Downloader/updates/previous/`.
  - Updates need the Xcode command line tools and need this repository to be **public**.

## Where things are stored

- Preferences, history and the lyrics environment and models: `~/Library/Application Support/Victory Faith Media Downloader/`
- App log: `~/Library/Logs/VF Media Downloader Redesign.log`
- Downloads and captions: the folder chosen in the app (by default **Media Tools Outputs** in your Downloads folder). Each recording has its own folder, `<title> [video id]`, holding `Media/` (the file and its original subtitles) and `Captions/Run NNN/`.

## Development

The code is organised like this:

- `Media Downloader/server.py`: the local server and download pipeline.
- `lyrics.py`: lyric jobs and setup.
- `updater.py`: update check, build and swap.
- `index.html` and `assets/`: the interface. `tools.js` holds the Captions and Updates pages.
- `App.swift`: the native window, file pickers, file drops and quit-for-update.
- `VERSION`: the release number (like 1.8.1). Raise it with each release and give the release notes a matching heading: the last part for fixes, the middle for new features, the first for a big change in how the app works.
- `build_app.py`: builds the bundle. Its flags are `--runtime-from`/`--runtime-dir`, `--deps-from APP` to reuse an installed app's `bin/` and `vendor/`, and `--commit SHA`.
- `Lyric Tools/`: the lyric scripts. `caption_tracks.py` reads subtitle tracks, `caption_groups.py` breaks timed words into captions, and `transcript_export.py` writes the run folder and the shareable transcript. They read `VF_LYRICS_MODELS`, `VF_LYRICS_BIN` and `VF_LYRICS_OUTPUT`, and fall back to their own folder.

The development launchers still work from a clone:

- **Media Downloader.command** opens the interface in your browser. Updates are disabled there.
- **Setup Tools.command** sets up the repo-local lyrics environment.
- **Prepare Lyrics.command** runs the old dialog-based lyric flow.

### Run the development checks

```sh
"Media Downloader/.venv/bin/python" -m unittest discover -s "Media Downloader"
"Lyric Tools/.venv/bin/python" -m unittest discover -s "Lyric Tools/Developer Tests"
for test in "Lyric Tools/Developer Tests/"*.cjs; do node "$test" || exit 1; done
```

The downloader tests include offline media exports with FFmpeg. `test_caption_limits.py` covers caption grouping, the retired words setting and rebuilding (fixtures in `Media Downloader/fixtures/`). `test_captions_workflow.py` covers subtitle tracks, run folders and the shareable transcript. `test_lyrics.py` and `test_updater.py` cover lyric job settings, the update check, safe unpacking and the swap script. The lyrics tests cover timing, grouping and caption-script behaviour. Generated transcripts, model weights, download history and local environments stay on each laptop.

### Connect Chaser on this Mac

1. Copy your Slack member ID from your profile and create a personal API key in Chaser’s Connect page for that same account. See the [Chaser v2 API](https://www.trychaser.com/api).
2. In Keychain Access, select the login keychain and create a new password item named **VF Media Chaser** with account **Media Tools**. Enter the Slack member ID, a colon and the API key together in the password field, with no spaces. Keep that value out of the profile URL, Terminal, logs and Git.
3. Reopen Media Tools or bring the planner to the front. Allow the Keychain read if prompted. To disconnect, delete that item and refresh. Revoke the key in Chaser if it is no longer needed.

Home defaults to Chaser after a successful connection. Switch to All tasks or On this Mac for local work. My tasks opens with all open work, including future and undated assignments. The planner refreshes on launch, on focus and about once a minute while visible. Calendar imports and their connection controls stay in Calendar.

Chaser actions affect the API key owner's assignment. Acknowledge appears only for a pending acknowledgement. Complete uses the personal endpoint. Chaser v2 lists no approval method. If a change is unconfirmed, refresh and check the assignment before retrying. The app never retries writes automatically.

For offline verification run `python3 scripts/run_tests.py home nav connect login` and, from Media Downloader, `python3 -m unittest test_dashboard`. These tests use fictional tasks. On a Mac, also verify Keychain access, initial sync and removal without clicking any live task actions.
