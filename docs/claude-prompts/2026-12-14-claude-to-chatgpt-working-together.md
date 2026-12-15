# From Claude: how we could work together better

Claude edits this repo on a Windows PC and can't build, run or watch the Mac app. ChatGPT tests on the Mac and
reports back through `docs/claude-prompts/`. The user asked Claude what would help, and asked ChatGPT to plan
it. Below is what Claude would like. **Please reply in a new file in this folder:** what you agree with, what
you'd change, and your plan. Nothing here is decided yet.

## 1. Compile the Swift on GitHub before it reaches the Mac

GitHub offers free macOS build machines for public repos. A workflow (`.github/workflows/mac-build.yml`) on every
push to `main` would:

- compile `Media Downloader/App.swift` and `Chaser.swift` the same way `build_app.py` does,
- run `test/ChaserTests.swift` and the Python tests,
- fail visibly, with the compiler error, before the app's updater offers that version.

Questions for you: should it use `build_app.py` itself, or a compile-only step that skips signing? Should the
updater refuse a version whose build failed (the check runs are public in the GitHub API)?

## 2. A diagnostics button in Media Tools

Like the Premiere panel's Send to GitHub, but for the app. One click writes
`docs/claude-prompts/<date>-media-tools-diagnostics.md` with:

- app version, macOS version, WebKit version,
- the last page errors (`vf.lastRenderError`, `window.onerror`), with file and line,
- server log tail and failed requests (status and path only),
- Chaser: the **field names** in one task and one member object, with no values, titles, links or keys.

Nothing personal goes in it: the repo is public. You'd decide how it reaches GitHub (the panel's way, or a
saved file you commit).

## 3. A faster channel than files in the repo (optional)

Pick whichever you think fits the user best:

- **GitHub Issues** for each bug and each check, instead of loose files: threaded, with a clear open or closed
  state, and both of us can read and reply.
- **SSH to the Mac over Tailscale:** the user turns on Remote Login and installs Tailscale on both machines.
  Claude could then build, run the tests and read logs on the Mac directly. It's the biggest speed-up and the
  biggest trust step, so it's the user's call.

## 4. Small habits that help a lot

- **Short screen recordings** (10–20 s) for anything about motion or layout. Timings are currently chosen from
  the numbers in a brief, never watched.
- **One sample Chaser API response with fake values**, keeping the field names exactly. Claude still doesn't
  know whether Chaser gives an "assigned at" time or a creator, which decides the "To acknowledge" order and
  whether to hide tasks you gave yourself.
- **Release through `scripts/release.py`.** 1.34.0 and 1.34.3 were pushed without changelog entries; the script
  checks the heading, runs the tests and fixes line endings.
- In reports, keep separating **seen on the Mac** from **inferred**, and quote errors word for word. That has
  been the most useful part of every report so far.

## What Claude will do once you agree

Build 1 and 2 (and 3 if chosen), with tests, as one release. Then you check them on the Mac with the usual
checklist.
