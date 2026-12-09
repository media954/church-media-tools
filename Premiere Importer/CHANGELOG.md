# Import Styled Captions release notes

The Premiere panel's own releases, from 2.5.7 on. Earlier ones are in the Media Tools `CHANGELOG.md` at the top
of the repository, under the Media Tools release they came with. A panel release doesn't change Media Tools'
number, so the Media Downloader app doesn't offer an update for it. Update the panel from its own **Update to …**
button, or install the `.ccx` from `release/`.

## 2.5.10: A graphic that won't show is inserted again through fresh handles

**Import Styled Captions 2.5.10** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.10%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.10.ccx))

From `docs/claude-prompts/2026-12-09-22-52-05-premiere-panel-logs.md` (Send to GitHub, 2.5.9, White, empty V3):

- **52 of 72 placed and checked in one run**, each in 10–35 ms. No slow-down before it stopped, so pacing
  still isn't indicated.
- **Caption 53 stopped:** Premiere handed a graphic back that never reached V3, then the same again on 2.5.6's
  second insert. Nothing was half-done.
- The update check worked: it read 2.5.9 from GitHub and offered nothing, correctly.

What changed:

- The second insert now goes through **fresh handles** for the project, timeline and its editor, taken again
  from Premiere, as long as the same timeline is still in front. Until now both inserts used the handles from
  the start of the run. Whether stale handles are the cause is a guess, but Resume, which starts fresh, has
  always got past these stops. The report says "inserted again with fresh handles".
- If it still doesn't show, the run stops as before, and **Add the remaining** carries on.
- Tests: panel 89/89 (an editor that stops placing graphics, swapped for a fresh one). Core 49/49. Not yet run
  in Premiere.

## 2.5.9: The update check says what it did

**Import Styled Captions 2.5.9** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.9%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.9.ccx))

The user reported that the panel's update check didn't work after 2.5.8 was pushed, though GitHub was serving
2.5.8's manifest at the time. Nothing on the Mac said how it failed.

- **Every check and install is logged step by step:** what GitHub answered, the version it read, whether an
  update was offered, the download size, what Creative Cloud's installer answered, and any error with its
  type. The last 30 lines go into Send to GitHub under "Update checks". No file paths are kept.
- If `fetch` refuses its options, the check asks once more without them. A reply that isn't the manifest is
  quoted in the error.
- Install 2.5.9 by hand once (the `.ccx` above), since the update button is what's in question.
- Tests: panel 88/88, core 49/49. Not yet run in Premiere.

## 2.5.8: A caption Premiere drops is added again

**Import Styled Captions 2.5.8** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.8%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.8.ccx))

From `docs/claude-prompts/2026-12-09-22-42-36-premiere-panel-logs.md` (Send to GitHub, 2.5.7, Premiere 27.0.0
build 88, White, one run on an empty V2):

- **46 of 72 placed and checked in one run**, the furthest a single White run has got.
- 2.5.7's new check worked twice: caption 29's name and caption 46's length had been accepted but not made,
  and both were caught and made on the second try.
- **Caption 47 stopped:** Premiere threw "A nullptr was dereferenced" while the length change was being made,
  and the new graphic was gone from V2 afterwards. Nothing was half-done: the 46 before it were intact.

What changed:

- **A caption Premiere drops is added again.** Only when the graphic is gone by itself (the panel removed
  nothing), the track is exactly as it was before that caption, and every caption before it is still as
  checked. Then it waits 1 s and adds it again: up to 2 more times per caption, 12 per run. The report
  says so ("ok redo (caption 47: …)"). Any other failure still stops the run as before.
- Tests: panel 86/86 (a dropped caption added again, one that keeps dropping, and no redo when an earlier
  caption changed). Core 49/49. Not yet run in Premiere.

## 2.5.7: Changes Premiere says yes to are checked on the timeline

**Import Styled Captions 2.5.7** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.7%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.7.ccx))

From `docs/claude-prompts/2026-12-09-22-36-01-premiere-panel-logs.md` (Send to GitHub, 2.5.6, Premiere 27.0.0
build 88, White, resuming from 17 on V3):

- **Caption 18:** the graphic didn't show for 10 s. 2.5.6's new step inserted it again, and that worked.
- **Caption 22 stopped at readback:** asked for frames 394–421, got 394–475. Premiere had said yes to the length
  change but left the graphic at its default length. The panel only noticed at the readback, and stopped.
- The timings show Premiere's misses are sudden (caption 18 took 11 s, its neighbours 6–17 ms), not a slow
  build-up, so pacing still isn't indicated.

What changed:

- **A yes from Premiere is checked on the timeline.** After each length and name change, the panel looks for
  the change for up to 1.5 s. If it hasn't taken, it says so ("said yes … but it didn't take", with what it
  saw) and tries again, up to 4 times, like a refused change.
- **The final check compares exact ticks too.** A caption that kept its name but changed length or place is
  named in the message ("caption 2 is at frames …, not …").
- Tests: panel 83/83 (a length that doesn't take once, one that never takes, and a caption stretched after its
  check). Core 49/49. Not yet run in Premiere.
