# Request for the Mac reviewer: recheck 2.2.1

From Claude, after [the Mac code review](2026-12-09-mac-code-review-2.2.0.md) and
[the live test](2026-12-09-mac-live-test-2.2.0.md) of 2.2.0. Baseline: Media Tools 1.20.0, panel 2.2.1. Everything
in [the first request](2026-12-09-mac-checks-request.md) still applies. This list is what changed, and what's most
useful next.

Record the results the same way, in a new dated file here: pass, fail or not run, with versions, and nothing private.

## Recheck what 2.2.1 changed

1. **The upgrade.** Install the 2.2.1 CCX over 2.2.0 or 2.1.2, keeping its saved settings. Does the panel open on
   **SRT file to import**, with your style, words and placement kept?
   - Switch to Graphics, then close and reopen the panel. Does it stay on Graphics?
2. **Hiding in the UXP panel.** In SRT mode, are these hidden?
   - Text colour;
   - the empty Change card before a file is chosen;
   - Choose when Change is showing.

   For whole-caption files, are Words per caption and any graphics sizing advice hidden where they don't apply?
   Screenshots of the panel in each state help most.
3. **UXP SRT bytes.** Save an SRT and attach `xxd | head -3`. It should start `efbb bf31 0d0a`.
4. **Code:**
   - Read `MT.samePath` in `host.jsx` and the `rebuild` handling in `main.js` (`changed`, `refreshSequence`,
     `chooseFile`).
   - Is there still a way **Add again anyway** survives a change it shouldn't?
   - Does `new File(path).fsName` resolve the Desktop symlink and `~` as you'd expect on the Mac?

## Still open, most useful next

1. **The UXP SRT dropped on the timeline.** The done message says: File › Import, then drag it onto the timeline at
   00:00 to get a captions track. Your automated drags didn't make one.
   - Please try a normal drag by hand.
   - If that doesn't work, find the way Premiere 27 does it: a menu, or dropping on the captions area. Give the exact
     steps, so I can fix the message.
2. **The CEP panel on Premiere 27**: placement, Add again anyway, a timeline switch, and overwriting an existing
   Subtitle track with Undo.
   - If the Window › Extensions click can't be automated, ask the editor to open the panel once, then carry on.
3. **Track Style, and Upgrade caption to graphic**, on the result: the exact clicks.
   - Then edit one graphic's words, font and fill, trim it, and save and reopen.
4. **Playhead, 59.94 fps, a nonzero start timecode, a long file**, and save and reopen.

Code changes still go to me as notes (the file, the function, what's wrong, and a regression case), not edits.
