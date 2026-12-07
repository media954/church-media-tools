# Victory Faith Church Media Tools

This repository contains the redesigned Media Downloader and the local Prepare Lyrics workflow. Clone it to edit the tools and use Git to move changes between Macs.

## Set up another Mac

Use an Apple silicon Mac with Python 3.12 for the full workflow. The local Whisper engine uses Apple’s Metal hardware. Allow room for the Python environments and about 3.5 GB of model downloads. Internet access is needed for initial setup and media downloads. Transcription runs locally after setup.

1. Sign in to GitHub as an account with access to this private repository. In GitHub Desktop, choose **File → Clone Repository** and select **media954/church-media-tools**. Alternatively, use an authenticated Git client to clone the repository.
2. With Homebrew installed, run the following in Terminal to install the prerequisites.

   ```sh
   brew install python@3.12 ffmpeg node
   ```

3. Double-click **Setup Tools.command** in the cloned folder. It creates local Python environments, connects FFmpeg and Node, and downloads the two pinned models. You can rerun setup after an interrupted download.
4. Open **Media Downloader.command** or **Prepare Lyrics.command**. Keep its Terminal window open while using the tool.

## Media Downloader

The development launcher opens the local downloader in your browser. Edit `Media Downloader/index.html`, `assets/`, and `server.py` for the interface and download pipeline. Restart the launcher after editing the server. Downloads default to the Mac’s Downloads folder. The app keeps preferences and history in the current user’s Library.

For just the downloader on a Mac, install the Homebrew prerequisites above, run `zsh scripts/setup-downloader.zsh` from the clone, then open **Media Downloader.command**. This skips Whisper and its models.

The native macOS window and folder picker are in `Media Downloader/App.swift`. To build a local app bundle, install the Xcode command line tools, run downloader setup, and supply a relocatable standalone **Python 3.12** runtime matching the Mac. An existing Media Downloader app can supply that runtime.

```sh
cd "Media Downloader"
python3.12 build_app.py --output "../dist/Media Downloader.app" --runtime-from "/path/to/Media Downloader.app"
```

On a fresh Mac, a standalone CPython 3.12 installation also works as the build input. For example, with `uv` installed, run these commands from the repository root.

```sh
uv python install 3.12
runtime_python="$(uv python find --managed-python --no-project 3.12)"
runtime_root="$("$runtime_python" -c 'import sys; print(sys.base_prefix)')"
python3.12 "Media Downloader/build_app.py" --output "dist/Media Downloader.app" --runtime-dir "$runtime_root"
```

Choose a new output path for each build. Homebrew-provided tools can depend on libraries installed on that Mac. Build on the target laptop for local development. The native app uses a local signature.

## Prepare Lyrics

Open **Prepare Lyrics.command**, choose an audio or video file, then select **Original** or **Timing trial**. Original is the default. Timing trial uses an additional English acoustic alignment pass. Each run creates its own folder in `Lyric Tools/Transcripts/`. Open **IMPORT - Grouped Lyrics.srt** for the grouped cues or **transcript.json** for raw word timings. Review automatic wording and sync before use.

Edit `transcribe.py` for local MLX Whisper decoding, `prepare_lyrics.py` for grouping and the launcher flow, and `timing_refine.py` / `timing_review.py` for the optional timing pass. The After Effects JSX import and caption scripts are included for manual use.

To run a transcription from the terminal, use the following from the repository root.

```sh
"Lyric Tools/.venv/bin/python" "Lyric Tools/prepare_lyrics.py" "/path/to/recording.mp4"
```

## Run the development checks

```sh
"Media Downloader/.venv/bin/python" -m unittest discover -s "Media Downloader"
"Lyric Tools/.venv/bin/python" -m unittest discover -s "Lyric Tools/Developer Tests"
for test in "Lyric Tools/Developer Tests/"*.cjs; do node "$test" || exit 1; done
```

The downloader tests exercise offline media exports with FFmpeg. The lyrics tests cover timing, grouping and caption-script behavior. The JSX host tests use mocks. Generated transcripts, model weights, download history, and local environments stay on each laptop.
