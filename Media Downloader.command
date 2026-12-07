#!/bin/zsh
set -eu
cd -- "${0:A:h}/Media Downloader"
exec .venv/bin/python server.py
