# Import Styled Captions (the Premiere panel): everything we know, 13 December 2026

For whoever picks the panel up next (ChatGPT on the Mac, or Claude). Facts first, then what's proven, what isn't,
and what's open. Current release: **2.8.5** (`Premiere Importer/release/`). The panel releases on its own; Media
Tools' VERSION doesn't change for it.

## What it is

A Premiere Pro panel that places styled captions on the timeline. One panel, two hosts: the UXP plugin (`.ccx`,
Premiere 27 / 2027, `plugin/main.js`) and the older CEP/ExtendScript panel (`(CEP).zip`, `plugin/host.jsx`). It reads
a caption file (SRT and the like, or Media Tools' Whisper transcription, which comes back through the Premiere
handoff) and puts one text graphic per caption on a video track, each timed to its words.

- **Styles** are Motion Graphics templates the editor made in Premiere (not After Effects): **Classic Gold**
  (Coolvetica, gold, black box, phrases) and **Bold White** (Bebas Neue, white, one word at a time). Each caption
  is its own copy of the template with its words baked in (`mogrt-words.js`), because Premiere's API can't set a
  graphic's text reliably.
- **Your own styles (2.7.0+):** select a styled caption on the timeline, then Save selected caption as a new style,
  or Update a style from it. Font, size, colour and position come from the saved project (`.prproj`, read by the
  panel); added effects (Tint, Drop Shadow…) are recorded and put on each new caption by the panel.
- **Track menu (2.8.0):** Next empty track, or any empty track. The same captions on another track are a copy.
- **Style cards (2.8.0):** a preview per style from the template's own thumbnail. Rename any style.
- **Look (2.8.5):** follows Premiere's theme (Darkest, Dark, Light) in Spectrum 2 style.
- **Troubleshooting:** Copy details and **Send to GitHub**, which opens a prefilled file in
  `docs/claude-prompts/*-premiere-panel-logs.md`. Long reports are shortened to fit the link (2.6.1); the rest is on
  the clipboard.
- **Updates:** the panel's own Update button downloads the `.ccx` and opens it in Creative Cloud.

## Proven on the Mac (from the editor's reports)

- Adding captions works: 72 of 72 placed and verified on a 1080 × 1350, 59.94 fps timeline (2.8.1, 2.8.2).
- The track menu and adding a second copy on another track work (2.8.0, 2.8.1 reports).
- Update a style from a caption reads the caption's text record (492 bytes, Bebas Neue) and its effects (2.8.1).
- Every effect setting is read back after it's set. In 2.8.1 one setting on one caption (a Drop Shadow's Softness)
  didn't take the first time; 2.8.2 sets such settings again, up to 3 tries.

## The glow problem (open)

The editor's glow is a **bought preset** (made of Tint plus five Drop Shadows). The panel puts the same effects with
the same visible settings on every caption, and Premiere reports them all as set, but **no glow shows**. The editor
found that building the same effects by hand with the same numbers doesn't glow either. So the preset holds
something Premiere's API doesn't show (hidden data, the effect's private data, or something else). Setting values
one by one can't copy it.

- **2.8.3 tried copying the effects exactly**, from the saved project into each caption's template. **Premiere
  crashed** and Creative Cloud then failed to install the plugin. No report came, so the cause isn't proven, but
  this was the only new step.
- **2.8.4 took that back out** and cleans styles saved by 2.8.3. The style log still lists what the saved project
  holds for each effect (controls, animated controls, private-data size). That data would show what the preset
  carries, but no 2.8.4+ report with it has come in yet.
- **What works today:** in Premiere, copy the glowing caption, select the others, Paste Attributes.
- **Don't retry template effects** without a safe way to test them on the Mac first.

## Not proven / unknown

- 2.8.4 and 2.8.5 haven't been reported from Premiere. Whether Creative Cloud installs them cleanly after the 2.8.3
  crash is unconfirmed.
- The style cards, rename and the 2.8.5 look were only seen in the browser mock.
- The browser tests (`python scripts/run_tests.py`: panel 110, core 49) run the panel against a pretend Premiere. A
  pass doesn't show Premiere does the same.

## Rules that still apply

- No After Effects work unless the user brings it up.
- Panel releases: `## 2.x.y` at the top of `Premiere Importer/CHANGELOG.md`, then
  `python scripts/release.py --panel 2.x.y --body notes.txt`. VERSION stays.
- New reports from the Mac: the `/mac-report` flow (read, find the exact message in the code, test, release).
