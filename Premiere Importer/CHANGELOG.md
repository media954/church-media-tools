# Import Styled Captions release notes

The Premiere panel's own releases, from 2.5.7 on. Earlier ones are in the Media Tools `CHANGELOG.md` at the top
of the repository, under the Media Tools release they came with. A panel release doesn't change Media Tools'
number, so the Media Downloader app doesn't offer an update for it. Update the panel from its own **Update to …**
button, or install the `.ccx` from `release/`.

## 2.8.7: Caption arrows and transcription requests

**Import Styled Captions 2.8.7** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.7%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.7.ccx))

- Captions can contain a literal `-->` without being mistaken for a new cue.
- Both panels try to remove the temporary transcription request if the rename fails before writing directly.

## 2.8.6: Fixes from a full review

**Import Styled Captions 2.8.6** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.6%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.6.ccx))

- A picked track is kept: after a stop or a failure, Add carries on there instead of on another track.
- Transcribe timeline audio has Stop waiting, and Load the last transcription says at once when it's gone.
- Captions from Media Downloader that can't be read no longer move the file picked before.
- CEP: a caption is never placed over another clip already in its place, and accents, curly quotes and emoji arrive whole.
- SRT times land on the right frame at 23.976 and 29.97 fps.
- SRT and WebVTT files with missing blank lines, notes, styles, tags or swapped times are read correctly.
- Tests: panel 119/119 (nine new), core 54/54 (five new), in Chromium and WebKit. Not yet run in Premiere.

## 2.8.5: A Premiere-style look that follows Premiere's theme

**Import Styled Captions 2.8.5** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.5%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.5.ccx))

Only the look changed: no caption, style or import code was touched.

- The panel follows Premiere's theme (Darkest, Dark or Light, under Preferences > Appearance), and changes with it
  while open. It used to be dark grey whatever Premiere showed.
- Spectrum 2, Premiere's own design since 2025: Adobe Clean, pill-shaped buttons, Premiere's accent blue on the
  one main action only.
- Laid out like a Mac app: rounded grouped sections like System Settings, sentence-case headings, the Captions /
  Troubleshooting switch as a segmented control, a clear focus ring, thin scroll bars in the CEP panel.
- Style cards and the style buttons are spaced with margins: UXP ignores `gap`, so in the UXP plugin they touched.
- Tests: panel 110/110 (one new: the theme follows Premiere), core 49/49. Not yet seen in Premiere.

## 2.8.4: Effects stay out of the templates again (2.8.3 crashed Premiere)

**Import Styled Captions 2.8.4** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.4%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.4.ccx))

The editor said the 2.8.3 update crashed Premiere, and Creative Cloud then couldn't install the plugin. No report
came. The likely cause is 2.8.3's new step: copied effects put inside each caption's template, which Premiere had
never been given.

- Styles no longer put effects into their template; the panel adds them, as in 2.8.2.
- Styles saved by 2.8.3 are cleaned when the panel opens: the copied effects come out of their template, which is
  then as Premiere made it.
- The style log still lists the effects found in the saved project (controls, animated, private data).
- Tests: panel 109/109, core 49/49. Not yet run in Premiere.

## 2.8.3: A style copies its effects exactly, bought presets included

**Import Styled Captions 2.8.3** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.3%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.3.ccx))

On the Mac (2.8.2), all 72 captions got Tint and 5 Drop Shadows with every visible setting matching the editor's
glow, read back from Premiere, but no glow showed. The editor then found that the glow is a preset they bought, and
the same effects with the same settings made by hand don't glow either. So the preset holds more than the controls
Premiere's API shows, and setting controls one by one can't copy it.

- Saving or updating a style now copies the caption's added effects exactly from the saved project: each effect
  with everything it refers to (controls, keyframes, private data). They go into the style's own template, so
  every caption arrives with them.
- When a caption arrives, the panel adds an effect only if it isn't already there. The report says how many came
  with the template ("6 came with the template"); if Premiere drops them, the panel adds them as before.
- The style log lists what was copied: controls, animated controls, private data.
- Styles saved before 2.8.3 don't have the copy: update them again from a caption with the preset on it.
- Tests: panel 108/108, core 49/49. Not yet run in Premiere.

## 2.8.2: A glow setting that doesn't take is set again

**Import Styled Captions 2.8.2** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.2%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.2.ccx))

On the Mac (2.8.1), Update Bold White took the caption's text record (492 bytes) and its glow (Tint, Drop Shadow
×5: white, opacity 25.5, distance 0, softness 400/200/100/50/…). Add put Bold White on 72 captions on V6, and
every glow setting was checked. All took except one: caption 4's fourth Drop Shadow kept Softness 10, not 50.

- Settings that didn't take are set again, up to 3 tries in all, before the caption is reported.
- Tests: panel 107/107, core 49/49. Not yet run in Premiere.

## 2.8.1: Updating a style works when the caption's text isn't in the project

**Import Styled Captions 2.8.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.1%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.1.ccx))

On the Mac (2.8.0), the editor put Bold White back, placed 72 captions, gave one the glow once (Tint, Drop
Shadow ×5), saved and clicked Update. The panel read the effects and the saved project (2.4 MB), then stopped:
"The saved project doesn't hold that caption's text record". In 2.7.1 a caption whose words had been edited had
one. An untouched caption's text seems to be kept elsewhere, or not at all.

- The text record is also looked for in any base64 value of the Source Text control, and under its BinaryHash
  anywhere in the project.
- If it still isn't there, the update goes ahead: the effects (the glow) and the text's position are taken, and
  the style keeps its own font, size and colour. The panel says so.
- The style log describes what Source Text holds instead (tags and value sizes, no words).
- Tests: panel 106/106, core 49/49. Not yet run in Premiere.

## 2.8.0: Pick the track, see the styles, shorter names

**Import Styled Captions 2.8.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.0%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.0.ccx))

The editor couldn't add the same captions a second time ("already on V5"). They asked to choose the track, to
see the styles and not just their names, and for shorter, better names.

- **Track** (under Placement): Next empty track, or any empty track of the timeline. Tracks with clips and
  locked ones are listed but can't be picked. The same captions on a picked track are a copy with their own
  import: the ones already on another track stay. If a picked track gets clips before Add, it is refused.
- "Already on V5" now says to pick an empty track under Track to add them again.
- **Style cards**: one per style, with the thumbnail Premiere saved in its template, its name, and what it does
  (Phrases, One word at a time, or the effects it adds, e.g. + Tint, Drop Shadow ×5). Click one to choose it.
  Styles taken from a caption show their template's thumbnail.
- **Shorter names**: Gold is Classic Gold, White is Bold White. **Rename** names any style, and the name is kept.
- Tests: panel 104/104, core 49/49. Not yet run in Premiere.

## 2.7.2: Each caption's effect settings are checked

**Import Styled Captions 2.7.2** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.7.2%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.7.2.ccx))

On the Mac (2.7.1), Update White saved, and Add put the effects on all 72 captions ("13 effects added, 45
settings set" per caption, then 19 and 66). But the editor saw no glow, and Premiere crashed once. The caption
White was updated from had the glow on it three times (Tint ×3, Drop Shadow ×16): it was a caption the panel had
already given the glow.

- After setting a caption's effects, each setting is read back. Any that didn't take are named in the report
  (effect › control: wanted, got), and the end message lists those captions.
- Taking a style shows effects with counts (Drop Shadow ×16). It warns when a caption has more than 8 added
  effects with repeats: the glow may be on it more than once, which slows Premiere down.
- The style log lists the added effects' values (colours as rgba), for Send to GitHub.
- Tests: panel 101/101 (Premiere accepting settings and not keeping them; a glow on a caption 9 times), core
  49/49. Not yet run in Premiere.

## 2.7.1: Update White works in Premiere

**Import Styled Captions 2.7.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.7.1%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.7.1.ccx))

On the Mac (2.7.0), Update White single-word from selected caption read the caption and its 10 effects (Drop
Shadows and a Tint, the glow). It read the saved project (2.4 MB) and the caption's 468-byte text record. Then
it stopped with "Invalid code point 2097134". Premiere's plugins have no TextDecoder, and the panel's own
fallback turned any bytes into a character. Bytes in the record that aren't text made one past the last valid
character (F7 BF BF AE).

- The panel decodes UTF-8 itself, properly. Bytes that aren't text become U+FFFD, or are skipped when the
  record's strings are read.
- Tests: panel 100/100 (with TextDecoder taken away, as in Premiere; this failed with the Mac's exact error
  before the fix), core 49/49. Not yet run in Premiere.

## 2.7.0: Styles from a caption on the timeline

**Import Styled Captions 2.7.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.7.0%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.7.0.ccx))

The editor said 2.6.0's Add a style (exporting a template file) wasn't the way they wanted. They want to style a
caption in Premiere and save that as a style, or update a style with it: White plus the glow they added to its
captions.

- **Save selected caption as a new style** and **Update [style] from selected caption**, in the Style card.
  Style one caption, save the project (⌘S), select the caption, click. The panel says what it read (font, added
  effects); a new style gets a name; Save or Update keeps it.
- The text's look (font, size, colour, box, position) is read from the saved project. Premiere doesn't let
  plugins read it on the timeline. It goes into a copy of the style's template.
- Effects added to the caption (a glow) and its Motion and Opacity are read through Premiere. Add puts them on
  each caption it places, and changes only the settings that differ. If Premiere won't, the caption stays and
  the end message names the captions that lack them.
- Updating Gold or White keeps its original: **Put back the original** undoes it. Your own styles have Remove.
- Troubleshooting › Send to GitHub includes "Last style from a caption": what was read, or why it stopped.
- Picking an exported template file (2.6.0) is gone.
- Tests: panel 99/99 (a new style with a glow, updating White and putting it back, the messages for nothing
  selected, two selected, an unsaved project and a caption not saved yet, and an effect Premiere won't make),
  core 49/49. Not yet run in Premiere: whether Premiere 27 adds effects from a plugin is the main open question.

## 2.6.1: Send to GitHub works with long reports

**Import Styled Captions 2.6.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.6.1%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.6.1.ccx))

The editor reported that Send to GitHub didn't open GitHub at all: the link was too long. The reports for 2.5.10 to
2.6.0 never arrived. Since 2.5.6 a report carries 40 lines of timings, and the link allowed about 21,000
characters.

- The link now stays under 7,500 characters. Long sections (Steps, Timings) keep their last lines, with a line
  saying how many earlier ones are on the clipboard. Only if it's still too long is the end cut.
- The full report is always copied too. The note says to select all in the GitHub file and paste, to send
  everything.
- If GitHub still won't open with the report in the link, the panel opens an empty file there to paste into.
- Tests: panel 97/97 (a long White report, and a link GitHub won't take). Not yet run in Premiere.

## 2.6.0: Add your own caption styles

**Import Styled Captions 2.6.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.6.0%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.6.0.ccx))

The editor asked for a way to turn a text layer they design into a new caption style, next to Gold and White.

How to make one:

1. In Premiere, make a text graphic that looks the way the captions should: font, size, colour, box, place in
   the frame. Type some sample words in it.
2. Select it on the timeline, then **Graphics › Export As Motion Graphics Template**. Save it anywhere, say a
   "Caption styles" folder. Keep the file: it's the style's backup.
3. In the panel, under Style, click **Add a style…** and pick that file.
4. Give it a name, tick **One word at a time** if it's a single-word style, and click **Add this style**.

It's then in the Style menu and chosen. Add places captions in it, a template copy per caption, the same way
as Gold and White.

- The panel reads the exported file itself and prepares it the way build.py prepares Gold and White. A test
  reads the real White and Gold exports and gets exactly what build.py gets from them.
- Styles are kept in the panel's own storage on that Mac, so they stay through panel updates. **Remove this
  style** asks once, then takes it out of the menu; captions already placed stay.
- It refuses, with the reason: a file that isn't a template, one made in After Effects, one with no editable
  text layer, one with more than one, and a name already used.
- The size check uses the style's own frame size, not Gold and White's 1080×1350.
- No GitHub backup button: a style is far too big for a GitHub link (about 70 KB, and links hold about 7 KB).
  The exported file is the backup; adding it again takes seconds.
- Tests: panel 95/95, core 49/49. Not yet run in Premiere.

## 2.5.11: Each caption is its own template

**Import Styled Captions 2.5.11** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.11%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.11.ccx))

A look across every White report (2.5.3 to 2.5.9) for one cause, instead of one more patch per symptom:

- Each caption is placed from its own copy of the style's template, with its words written in. But every copy
  kept the style's **template ID** (`capsuleID`), source ID and clip IDs. Its words' data also kept the
  style's **BinaryHash**: a 12-byte hash and then the data's length + 12, so the wrong length for every copy.
  To Premiere, 72 White captions were 72 differing versions of one template.
- That fits what the Mac showed: lengths back to exactly the template's own 81 frames (captions 22, 46),
  names back to Premiere's default "Graphic" on captions placed earlier (29, Gold 13, and 5 in 2.5.3), graphics
  dropped mid-edit ("A nullptr was dereferenced") or never shown (9, 18, 29, 40, 46, 47, 53). Failures were more
  likely the more captions there were: White's 72 rarely finished, Gold's 21 usually did. And they got further
  after a fresh start.
- Not proven: the hash's method isn't known, and Premiere's internals aren't visible.

What changed:

- **Every copy gets new IDs:** template, source and clip IDs, each new one used everywhere the old one was.
  Its words' data gets a key of its own with the right length. The hash part is random, since the method isn't
  known; Premiere already accepted keys that didn't match.
- The 2.5.6–2.5.10 safety nets stay: the second insert, the checks, redoing a dropped caption, the final check.
- Premiere may now list each caption as a template of its own (say, in a bin). If so, that's expected.
- Tests: panel 90/90, core 49/49. Not yet run in Premiere.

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
