# Victory Faith Church Media Tools

The Mac apps (Media Downloader, Prepare Lyrics) and the Premiere caption panel (Import Styled Captions) are
edited on a Windows PC and used on a Mac. Changes reach the Mac by pushing to `main` on GitHub:
`media954/church-media-tools`, which is public. The app's updater pulls them from there.

## Rules

- **Mac only. Never launch, build or open the apps here.** Pure tests are fine (below). `Windows Preview/` is
  the one Windows exception: a look-only preview with fake data.
- **LF line endings in every file.** CRLF breaks the zsh `.command` scripts. The repo has `core.autocrlf=false`.
  `scripts/release.py` checks staged files.
- **Every push is a release.** Bump `VERSION`, add `## X.Y.Z: Title` to the top of `CHANGELOG.md`, then commit
  and push to `main` without asking. Bump the Premiere panel's own version (2.x.y) only when the panel changed.
- **No After Effects work** (AE-made MOGRTs and the colours that need them) unless the user brings it up.
- Never enter passwords or 2FA codes for the user.
- **Shell gotcha:** Bash heredocs here mangle backslash escapes (`\n`, `\b`, `’`). Edit with the Edit tool
  or with a .py script made by the Write tool. `host.jsx` must stay ASCII: use `’` escapes.

## Commands

```bash
python scripts/run_tests.py            # Premiere panel + core tests in headless Edge (~10 s)
python scripts/run_tests.py all        # plus Media Downloader's Python tests
python scripts/release.py 1.23.4 [--panel 2.5.3] --body notes.txt   # test, bump, build, commit, push
```

The browser tests are mocks of Premiere: a pass doesn't show that Premiere does the same.

## Layout

- `Media Downloader/`: the main Mac app. `App.swift` is the window, `server.py` the local API (yt-dlp, FFmpeg,
  Whisper captions, and the Premiere handoff watcher), `assets/` + `index.html` the UI, `test_*.py` its tests.
- `Premiere Importer/plugin/`: one panel, two hosts.
  - `main.js` is the UI and the UXP path (Premiere 27).
  - `host.jsx` is the CEP/ExtendScript path.
  - `captions-core.js` (MTCaptions) holds the parsing, timing and frames, with no Premiere.
  - `mogrt-words.js` bakes each caption's words into its own copy of the template.
  - `build.py` makes the `.ccx` and the CEP `.zip`. The current pair lives in `Premiere Importer/release/`.
- `Premiere Importer/test/`: `panel.test.html` (the panel against a mock Premiere; switches like `nullAt`,
  `vanish`, `staleHandle` reproduce Mac failures) and `core.test.html`.
- `docs/premiere-styled-captions.md`: how the panel works, plus a section per version on what changed and why.
- `docs/claude-prompts/`: what comes back from the Mac. The panel's Send to GitHub button makes
  `*-premiere-panel-logs.md`; ChatGPT, which tests on the Mac, writes the other reports. `*-mac-check-*.md`
  files are our checklists for ChatGPT. New reports: use the `/mac-report` skill.
- `Lyric Tools/`, `scripts/`: Prepare Lyrics and setup helpers.
