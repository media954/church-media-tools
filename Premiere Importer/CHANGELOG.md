# Import Styled Captions release notes

The Premiere panel's own releases, from 2.5.7 on. Earlier ones are in the Media Tools `CHANGELOG.md` at the top
of the repository, under the Media Tools release they came with. A panel release doesn't change Media Tools'
number, so the Media Downloader app doesn't offer an update for it. Update the panel from its own **Update to …**
button, or install the `.ccx` from `release/`.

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
