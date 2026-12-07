#!/bin/zsh
set -eu
cd -- "${0:A:h:h}/Media Downloader"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
python3.12 -m venv .venv
mkdir -p bin vendor
for tool in ffmpeg ffprobe node; do
  location=$(command -v "$tool") || { print -u2 "Missing $tool. See README.md."; exit 1; }
  ln -sfn "$location" "bin/$tool"
done
.venv/bin/python -m pip install --upgrade --target vendor -r requirements.txt
