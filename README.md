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

- **Download**: paste a YouTube, TikTok, Instagram or Facebook link, choose the format and an optional section, then download. The preview shows the video's thumbnail. **Export options** is open below it to change the format, quality, subtitles, destination or **Even out volume**. While downloading, the status line says what is happening (which track, how much, how fast). Paste several links together to download them one after another. When the file is audio or video, **Make captions** sends it straight to the Captions page.
- **Settings › Downloading**: **Update download engine** gets the newest yt-dlp without rebuilding the app (it also checks weekly). **Sign in with your browser** lets private or members-only videos download.
- **Captions** (for songs, sermons or any recording): choose a recording or a recent download, pick **Original** (fastest) or **Timing trial** (slower, with extra word alignment), set **Show early by** with the − and + buttons (0 s by default), then press **Make captions**.
  - The first time, the button says **Set up captions**. It installs the speech-recognition packages and downloads the models, about 4 GB. Keep the app open until it finishes.
  - Results go to a **Lyrics** folder inside your download folder. Import **IMPORT - Grouped Lyrics.srt** into After Effects with *Import Editable Lyrics.jsx* (in the app's `tool/lyrics` folder). Review wording and timing before use.
- **Check for updates** compares the app with the latest version on GitHub.
  - **Update now** downloads that version and builds a new copy of the app using this app's own Python, FFmpeg and Node, then checks it.
  - When the new copy is ready, the app restarts by itself: it quits, swaps in the new copy and reopens once. If a download or captions job is running, it waits for that to finish first and says so.
  - If anything fails before the swap, the current app is left unchanged.
  - The previous version is kept in `~/Library/Application Support/Victory Faith Media Downloader/updates/previous/`.
  - Updates need the Xcode command line tools and need this repository to be **public**.

## Where things are stored

- Preferences, history and the lyrics environment and models: `~/Library/Application Support/Victory Faith Media Downloader/`
- App log: `~/Library/Logs/VF Media Downloader Redesign.log`
- Downloads: the folder chosen in the app (Downloads by default), with lyric output in its `Lyrics` subfolder.

## Development

The code is organised like this:

- `Media Downloader/server.py`: the local server and download pipeline.
- `lyrics.py`: lyric jobs and setup.
- `updater.py`: update check, build and swap.
- `index.html` and `assets/`: the interface. `tools.js` holds the Captions and Updates pages.
- `App.swift`: the native window, file pickers and quit-for-update.
- `build_app.py`: builds the bundle. Its flags are `--runtime-from`/`--runtime-dir`, `--deps-from APP` to reuse an installed app's `bin/` and `vendor/`, and `--commit SHA`.
- `Lyric Tools/`: the lyric scripts. They read `VF_LYRICS_MODELS`, `VF_LYRICS_BIN` and `VF_LYRICS_OUTPUT`, and fall back to their own folder.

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

The downloader tests include offline media exports with FFmpeg. `test_lyrics.py` and `test_updater.py` cover lyric job settings, the update check, safe unpacking and the swap script. The lyrics tests cover timing, grouping and caption-script behaviour. Generated transcripts, model weights, download history and local environments stay on each laptop.
