# Media Tools release notes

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
