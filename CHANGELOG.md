# Media Tools release notes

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
