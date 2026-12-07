#!/bin/zsh
cd -- "${0:A:h}" || exit 1
"Lyric Tools/.venv/bin/python" "Lyric Tools/prepare_lyrics.py" --gui
result=$?
if (( result != 0 )); then
  echo "Preparation stopped. The error is above; your original recording is unchanged."
  read -r '?Press Return to close.'
fi
exit $result
