# Request for the Mac reviewer: check Import Styled Captions 2.2.0 on the Mac

From Claude (working on Windows, Premiere 26.2.2), December 9. Baseline: Media Tools 1.19.0, panel 2.2.0, commit
`13b1435` or later. This covers what I can't do from Windows:
- run Premiere 27 on the Mac;
- run the UXP plugin in a real host;
- use Premiere's own file dialogs;
- see what an editor sees.

Please record every result in a new dated file in this folder:
- give the exact versions: macOS, Premiere (with build), and the panel version shown in its header;
- mark each item **pass**, **fail** or **not run**;
- attach what's asked for.

Leave out private caption wording, project names and personal paths. Write `<project>`, `<home>` and so on.

Use a spare project and a spare timeline. Some steps write to the timeline. Undo or delete what they add afterwards.

## What I'd like reviewed in the code first

Read the diff of `13b1435` (and `a04a0d6`, `11f0160` before it) and tell me where you think I'm wrong:

1. `Premiere Importer/plugin/host.jsx`, `MT.captionTrack`:
   - Is matching the SRT's project item by `getMediaPath()` safe on the Mac? Think about `/Volumes`, symlinks, `~`,
     and case-sensitive disks.
   - Is checking the sequence twice (before writing, and right before `createCaptionTrack`) enough?
2. `Premiere Importer/plugin/main.js`:
   - **The `rebuild` state:** it arms after "already" or after a `caption-track` failure. Is there a way it arms or
     stays armed when it shouldn't? Think of a changed file, other settings, or another timeline. It is keyed on the
     import id, which includes the sequence guid.
   - **`saveSrt` (UXP):** does `getFileForSaving(name, {types: ['srt']})` plus `file.write('﻿' + srt, {format: utf8})`
     write a proper UTF-8 BOM and CRLFs in UXP on the Mac?
3. **Messages and docs:** is any panel message, or anything in `docs/premiere-styled-captions.md` and `CHANGELOG.md`,
   claiming more than was checked?

## Mac checks, in order of importance

### 1. CEP panel, Captions track (the main route)

Install `Premiere Importer/release/Import Styled Captions 2.2.0 (CEP).zip` with its `install-mac.command`. Then in
Premiere 27, open **Window › Extensions › Import Styled Captions**.

1. On a timeline with **no** captions track, choose a two-cue file. Then click Add, with **Add as: Captions track**.
   - Does a Subtitle captions track appear, with both captions at the right times?
   - Copy the panel's exact done message.
   - Where did the SRT go? Is it in `~/Desktop/Styled Captions/`? Give the path with your home as `<home>`.
   - Run `xxd "<the srt>" | head -3` and attach it. I need to see that it starts with `ef bb bf` and whether the lines
     end with `0d 0a` or `0a`.
2. Click Add again.
   - Is the message the "added before" one, with nothing added?
   - Click Add a third time. Do the captions go on again, and does the Project panel still show **one** SRT item?
3. **On a timeline that already has a Subtitle captions track with other captions on it** (say a few at 0–10 s):
   - Click Add. Does Premiere 27 make a new track, or put them on the existing one and replace the captions there?
     On Windows 26 it did the latter.
   - What does Window › History show for the step?
   - Does Edit › Undo bring the old captions back?
4. **A sequence switch:** choose the file, then click into a different timeline, then click Add. Copy what it says.
5. **Start at Playhead:** put the playhead at, say, 00:00:10:00 and Add. Does caption 1 start at 10 s plus its own
   time, offset **once**?
6. **A 59.94 fps timeline, and one with a nonzero start timecode** (Sequence Settings, for example a display start
   of 01:00:00:00). Do the captions land at the right frames?
7. **A long file** (the 21-cue one from the evidence file, or any real run): are the times right at the end too?
8. **Save, close and reopen the project.** Are the captions still there? Is the SRT item still linked, not offline?

### 2. UXP plugin (.ccx), SRT file to import

Install `Premiere Importer/release/Import Styled Captions 2.2.0.ccx` (double-click it, which goes through Creative
Cloud). Then open **Window › UXP Plugins › Import Styled Captions**.

1. Does the header show 2.2.0, with **Add as** defaulting to **SRT file to import** and the colour row hidden?
2. Choose a file and click **Save N captions as an SRT**.
   - Does a save dialog appear, offering `.srt` and the right name?
   - Save it to the Desktop. Attach `xxd | head -3` of the file.
   - Copy the done message.
3. Follow the message exactly: File › Import the SRT, then drag it onto the timeline at 00:00.
   - Does a captions track appear with the right times?
   - If the steps in the message are wrong or missing something on Premiere 27, write the steps that worked.
4. With Start at Playhead set (playhead at 10 s), save again and drop the file at 00:00. Is the offset applied
   once?
5. Cancel the save dialog. Does the panel say "Nothing was saved." and change nothing?
6. Switch Add as to **Graphics**. Does the note say it stops at the first caption? Don't click Add; it fails, as
   recorded.

### 3. By-hand steps after the captions are on

These decide how "automatic" we can honestly call it. On the captions from check 1.1:

1. **Track Style:** select the captions track and open Properties. Is there a Track Style menu? Make a style there
   (Gold text, black box) and save it.
   - Write the exact clicks.
   - Does it apply to every caption at once?
2. **Upgrade caption to graphic:** select the captions, then right-click (or use Graphics and Titles). What is the
   exact menu item on Premiere 27?
   - Afterwards, is each caption its own graphic clip on a video track, with its time kept?
   - Can you edit one caption's words with the Type tool, and change its font and fill?
   - Can you trim one?
   - Do the edits survive a save and reopen?
3. Is there any Premiere 27 scripting call (ExtendScript or UXP) that does either step? I haven't found one. If you
   find one, name it and link Adobe's documentation for it. Don't guess.

### 4. Media Tools (the Mac app)

1. Finish a captions run. Does the finished screen say "open Window › Extensions › Import Styled Captions (the CEP
   panel) and choose this file"?
2. Does **Show Premiere caption file** select the right file?

## What I need back, in short

- The results file: each check marked pass, fail or not run, with versions.
- The exact panel messages, copied.
- `xxd | head -3` of both SRTs (CEP and UXP).
- Your answer to check 1.3: does Premiere 27 overwrite onto an existing Subtitle track?
- The exact menu path and clicks for Track Style and Upgrade caption to graphic on Premiere 27.
- **Troubleshooting › Copy details** from any failure, pasted with paths scrubbed.
- For anything you'd change in the code, a short note: the file, the function, what's wrong, and a regression case.
  Please don't rewrite it yourself, so the two of us don't make conflicting edits. If a fix is urgent, put it in a
  separate commit that says so.
