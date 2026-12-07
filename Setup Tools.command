#!/bin/zsh
set -eu
cd -- "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ "$(uname -sm)" != "Darwin arm64" ]]; then
  print -u2 "The local MLX lyrics workflow needs an Apple silicon Mac. On an Intel Mac, follow the downloader-only setup in README.md."
  exit 1
fi
for bin in python3.12 ffmpeg ffprobe node; do
  command -v "$bin" >/dev/null || { print -u2 "Missing $bin. Install the prerequisites in README.md and run setup again."; exit 1; }
done
python3.12 -m venv 'Lyric Tools/.venv'
py='Lyric Tools/.venv/bin/python'
"$py" -m pip install -r 'Lyric Tools/requirements.txt'
ln -sfn "$(command -v ffmpeg)" 'Lyric Tools/.venv/bin/ffmpeg'
./scripts/setup-downloader.zsh
"$py" scripts/fetch_models.py
print "Ready. Open Prepare Lyrics.command or Media Downloader.command."
