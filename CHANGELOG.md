# Media Tools release notes

## Visual polish (December 8, 2026, after build ae58b0a)

From the polish brief in [issue #1](https://github.com/media954/church-media-tools/issues/1).

- **Deeper greys.** Canvas, panels, cards and controls are one step darker; dividers and resting borders are a little stronger so fields and buttons stay recognisable.
- **The tab highlight fades between tabs.** It sinks and fades out under the tab you leave (90 ms), jumps while invisible, then rises and fades in under the tab you chose (130 ms). It never crosses the gap. It works the same left, right, and into or out of Settings, where it sits under the gear. A second click mid-way ends on the latest choice; Reduce Motion places it directly.
- **One focus outline in the link box.** Typing in the link field outlines only the field; Tab to **Load video** moves the ring to the button. The bar around them keeps its plain border.
- **No accidental text selection.** The header, tabs, buttons, icons and toggles can't be highlighted by dragging. Fields, paths, status messages, transcripts and error details can still be selected and copied.
- **Buttons have consistent jobs.** White filled = the next step. Secondary buttons lift on hover. Icons tint on hover. Cancel buttons say what they cancel (**Cancel download**, **Cancel captions**, **Cancel update**) and use red, which is now kept for cancelling and errors. Keyboard focus draws an accent ring; disabled buttons stay still.
- **Stronger wordmark.** Larger logo (32 × 27 px) and "Media Tools" in the Mac's display face at 17 px semibold. Controls keep DM Sans.
- **Settings › Appearance: accent colour.** Blue (default), Violet, Mint or Apricot, made from the blue in OKLCH (same lightness, similar chroma, new hue). The highlight, focus ring and hover tint follow it. It applies at once, is remembered across relaunches, and works as a keyboard radio group. Status colours don't change.

Not yet done on a Mac: the review pass in the native app (Download → Settings → Captions and back, rapid switching, Reduce Motion, every accent at both window sizes, Cmd+C on an error) and the before/after screenshots and recording.

## Captions, preview and polish

- **Lyrics is now Captions.** The tab, page and buttons say Captions (**Make captions**, **Set up captions**), since it works for any recording, not just songs. Output files and folders are unchanged. The download subtitle option is now called **Subtitles** so the two don't get mixed up.
- **Show early by** starts at 0 seconds and has large − and + buttons (hold to keep stepping) instead of the small arrows.
- **Show After Effects scripts** is gone from the Captions page.
- **Download preview** shows the video's thumbnail only; it no longer fetches still frames as you move the playhead.
- **Export options** is open by default.
- **Live download status.** Beside "Downloading" the status line says what is happening now: which track (video or audio), how much has arrived and how fast, or steps like "Talking to YouTube" and "Joining the video and audio".
- Buttons squeeze in slightly when pressed and spring back (off when the Mac's Reduce Motion is on).
- **Top tabs:** the highlight and underline slide smoothly to the tab you pick (stretching toward it, then settling), and only the tab's word squeezes when pressed.

## Downloading improvements

- **Download engine updates without a rebuild.** Settings › Downloading › **Update download engine** installs the newest yt-dlp into Application Support. It checks the newest version on PyPI, checks the file against PyPI's checksum, and checks that the new version starts before using it. The app also checks once a week on its own. **Use previous version** undoes a bad release, and the weekly check won't reinstall that version.
- **Plain-English errors.** Private, age-restricted, sign-in-only, removed, region-blocked and rate-limited videos each say what happened and what to do. So do unsupported links, site changes ("Update the download engine") and a full disk. yt-dlp's full output stays under Details.
- **Sign in with your browser** (Settings, off by default). Uses Chrome, Safari, Firefox, Edge or Brave's sign-in for private or members-only videos. Safari needs Full Disk Access for Media Tools; Chrome asks once for Keychain access.
- **Several links at once.** Paste up to 20 links into the link box and press **Download N videos**. Each link is saved as a whole video with the current export options, and gets its own row with its result. One failure doesn't stop the rest.
- **Even out volume** (Export options). Levels the sound to −16 LUFS so clips from different channels play back at a similar volume. Only the audio is re-encoded. Not offered for "Original audio".
- **Retry after a dropped connection.** yt-dlp retries short drops itself; longer ones are retried twice more and continue the partly downloaded file.
- **Copied links.** Coming back to the app with a video link copied offers **Use copied link** under the link box. The app only ever reads supported video links from the clipboard.

## Workspace and tab refresh

- **Download** opens with the link field and recent downloads. Once a video loads, **Export options** sits below the preview and shows the format, quality and destination at a glance. Open it to change those settings, captions or precise cut. The trim fields stay with the timeline when the window is short.
- **Lyrics** keeps recording selection, recent recordings and timing settings together. Completed runs still offer **Reveal grouped SRT** and **Show output folder**.
- **History** can be searched by title, source, format or date. **Settings** keeps the update and version controls.
- A compact job bar shows progress, **View job** and **Cancel** when you switch away from a running download, lyric job or update. Reconnection keeps the known stage and progress visible.

### Lyrics setup on existing builds

On December 7, a first-time Lyrics setup failed on build `e5f6be8`. The Python bundled with that installation lacked `ensurepip`, so virtual environment creation stopped before the speech models downloaded. The setup log reported a failure during “Creating Python environment.”

The affected Mac was repaired using the previously installed, matching lyric packages and both local models. A short spoken sample completed Whisper transcription and Timing trial and produced a grouped SRT. This was a local repair. Clean-install error handling and packaging are tracked separately from the tab work. A future build should either include a Python runtime with a working pip bootstrap or provide its own, then test **Set up lyrics** from an empty application-support folder.

**Fixed:** **Set up lyrics** no longer needs `ensurepip`. It creates the environment without pip, then installs pip with the app's own Python, or with PyPA's official `get-pip.py` if that isn't possible. **Repair lyrics setup** uses the same steps. Still to test on a Mac: setup from an empty application-support folder.

### Review reference

The original review documents short-window trim, job recovery, save and history behavior, model setup, update recovery, and the tab proposal. This release focuses on the workspace and navigation. [Media Tools UX review and tab layout proposal](https://github.com/media954/church-media-tools/issues/1)
