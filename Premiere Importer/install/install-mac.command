#!/bin/zsh
# Installs the Import Styled Captions panel (CEP) for Premiere on this Mac.
# Double-click it (if macOS says it can't check it: right-click › Open). Quit Premiere first.
set -e
here="${0:A:h}"
source="$here/Import Styled Captions"
dest="$HOME/Library/Application Support/Adobe/CEP/extensions/com.mediatools.styledcaptions.cep"

if [[ ! -f "$source/CSXS/manifest.xml" ]]; then
  echo "The panel folder (Import Styled Captions) isn't next to this script. Unzip the whole download and try again."
  exit 1
fi

mkdir -p "${dest:h}"
rm -rf "$dest"
cp -R "$source" "$dest"
xattr -dr com.apple.quarantine "$dest" 2>/dev/null || true

# Premiere only loads panels that aren't signed by Adobe's store when this is on (per CEP version, for this user only).
for v in 9 10 11 12 13; do defaults write "com.adobe.CSXS.$v" PlayerDebugMode 1; done

echo ""
echo "Installed. Start Premiere and open Window › Extensions › Import Styled Captions."
echo "(If Premiere was open, quit it and start it again.)"
