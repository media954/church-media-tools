# Import Styled Captions (Premiere plugin)

One panel in Premiere that turns a Media Tools captions file into timed, editable caption graphics on their own video
track, in one of the editor's two styles. From [issue #3](https://github.com/media954/church-media-tools/issues/3).

Each Media Tools caption run (from 1.13.0) holds three files, named by what they're for. **Show Premiere caption file** on the finished Captions
screen selects the first one in Finder:

| File | What it's for |
| --- | --- |
| `01 - PREMIERE CAPTIONS - <title>.json` | **choose this in the panel** (recommended) |
| `02 - CAPTIONS SRT - <title>.srt` | the alternative: works in the panel and in any editor |
| `03 - SEND FOR SHORTS - <title>.json` | the same transcript as 01, to send to whoever picks the clips |

The panel reads the file's contents, not its name, so renamed files work, and so do earlier runs' files
(`<title> - SEND FOR SHORTS.json`, `<title> - Captions.srt`, and `grouped-timings.json` from the review folder).
What it does depends on the timing in the file, which the panel shows as soon as you choose it:

| Timing | From | What the plugin does |
| --- | --- | --- |
| word timings | a Whisper run, or YouTube automatic subtitles | regroups to the panel's words per caption, half a second early for reading |
| whole-caption timing | any SRT, or a transcript from uploaded YouTube subtitles | keeps the captions, or splits long ones (see below) |

Word-timed files give the accurate result, especially for one word at a time. **How many words each caption shows is
chosen here, in the panel** (Media Tools no longer has that setting): the Premiere file keeps every word time, so the
same file can be added again at another setting without transcribing again. Each import goes on its own new track.

Needs **Premiere 25.6 or later**; the editor's Mac has Premiere 2027 (27.x), where writing caption text through a
template is documented.

## The two styles

The editor designed both in Premiere and exported them as Motion Graphics templates: 1080 × 1350 (4:5), each with
one editable text control named `TextLayer`. The plugin places one copy per caption and writes the words into
`TextLayer`; the font, colour, box and position stay exactly as exported.

| Style | Look | Words per caption |
| --- | --- | --- |
| **White single-word** | Bebas Neue Regular 109, white, centred, no box, subtle glow | always 1 while chosen |
| **Gold with black box** (default) | Coolvetica Regular 65, gold, centred, black box | your choice, 4 by default |

Both fonts must be installed on the Mac that runs Premiere.

**Glow.** The white style's glow comes from the editor's own **MotionPulse - Text Glow (10%)** effect. The exported
white template doesn't include it (its definition lists no effects), so add it after importing: select every caption
on the new track and drag **MotionPulse - Text Glow (10%)** from the Effects panel onto them; Premiere applies it to
all of them at once. The panel reminds you when it finishes. A later template that includes the glow is used
automatically, and the reminder goes away.

**Colour.** The templates expose only the text, not a colour, so the plugin keeps each style's own colours and has no
colour setting. Premiere 2027's text tools can change a caption's font and size but not its colour. For another colour,
change it in the design in Premiere and export a new template, or add a colour effect (such as **Tint** or **Fill**)
to the captions the way the glow is added.

## Install

1. Download [`Import Styled Captions 1.0.2.ccx`](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%201.0.2.ccx)
   (it's kept in the repository at `Premiere Importer/release/`). From a terminal on the Mac:
   `curl -L -o "$HOME/Downloads/Import Styled Captions 1.0.2.ccx" "https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%201.0.2.ccx"`
2. Quit Premiere, then double-click the `.ccx` file. Creative Cloud installs it (it may say the plugin isn't from the
   Adobe marketplace; that's expected for a plugin made for this church).
3. Open Premiere. The panel is under **Window › UXP Plugins › Import Styled Captions** (in some versions the menu is
   **Window › Extensions** or **Plugins**). After the first time, open it from the same menu.

If double-clicking doesn't install it, use Adobe's **UXP Developer Tool**: **Add Plugin**, choose `manifest.json`
inside the unzipped `.ccx` (it's a zip file), then **Load**.

## Use

1. Open the sequence the captions are for (a 1080 × 1350 short is what the styles were designed for; another shape
   works, and the panel reminds you to check size and position).
2. In the panel, **Choose captions file…**. It shows the file, its timing, the first caption and where it will go.
3. Choose the **Style**, and for Gold with black box the **Words per caption**. The preview gives an idea of the look;
   Premiere shows the real one. The plugin remembers your choices.
4. Choose where file time 0 goes: **the sequence start** (for a recording that starts at the start of the sequence)
   or **Start at playhead**. If the captions run past the end of the sequence, the panel says so first.
5. **Add captions**. They go on a new video track above everything else; nothing else in the sequence changes. The
   panel says how many it added and on which track.

Each caption is a separate graphic: double-click it in the Program Monitor to fix a word, or drag its ends.

The panel scrolls inside itself (wheel, trackpad, or Tab to move between controls), so in a short dock the
lower settings, **Add captions** and **Check template** are still reachable.

### Files with no word times

An SRT, or a transcript from YouTube subtitles, only has times for whole captions. Choose:

- **Keep original timing**: one graphic per caption, exactly as the file times it. Captions with more words than the
  limit are counted in the panel (with White single-word, that's almost all of them).
- **Split approximately**: long captions are cut into pieces of at most the limit, inside the caption's own time,
  each piece getting time in proportion to its letters. These times are estimates; check them by ear.

### If it stops part way

Click **Add captions** again with the same file and settings. Every caption carries a short code in its name (for
example `Caption 0012 [mt1a2b3c4d]`), so the plugin finds the ones already made and adds only the rest, on the same
track. It never doubles a caption.

Before adding anything, the plugin checks the whole file: times, lengths, overlaps and text. A file it can't use
stops with a message and the sequence isn't touched. After the first caption it checks that no other clip moved and
that the template's text could be set; if not, it removes that caption and stops.

## Packaging (after changing the plugin or a template)

1. Copy the two exported templates into `Premiere Importer/plugin/templates/`, named exactly
   `White single-word.mogrt` and `Gold with black box.mogrt`.
2. Run `python3 "Premiere Importer/build.py"`. It makes `Premiere Importer/dist/Import Styled Captions 1.0.2.ccx`, and
   refuses if a template is missing.
3. Raise `version` in `Premiere Importer/plugin/manifest.json` first, so Premiere sees an update, and copy the new
   `.ccx` into `Premiere Importer/release/` (replacing the old one) so the download link above serves it. It can also be
   attached to a GitHub release.

## Check template (the prototype from the issue)

Before using the plugin on a real project, and after a Premiere update, open the panel, scroll to **Check the
templates** and click **Check template** with a 1080 × 1350 sequence open. It:

- records the Premiere version and the sequence's size, frame rate and start timecode;
- adds one test caption per style at the playhead on a new track, asking for an exact length of two seconds;
- reports the frames asked for and given, the text control it found (`TextLayer` expected), the font Premiere
  reports against the design, whether the glow came with the white template, and whether any other clip moved.

Then by hand: compare both with the designs (fonts resolved, gold and box, white with glow), add the glow to the white
one if needed, edit one caption's text, save, close and reopen the project, and check they are still editable and
the glow is still there. Delete the test captions and note the result in the issue.

## Checked so far

The two templates in `Premiere Importer/plugin/templates/` are the editor's exports from Premiere 2027 (made at
59.94 fps; that doesn't matter, the plugin sets every caption's length). Their definitions confirm: 1080 × 1350, one
text control `TextLayer` (Premiere's text type), fonts Coolvetica-Regular (gold) and BebasNeue-Regular (white), and no
effects. Their font and size are locked in the template, which is what keeps the design intact.

On Windows, without Premiere (there's no Premiere on the development PC):

- `Premiere Importer/test/core.test.html`: checks of reading, grouping, frames, the two styles and retries, on files
  made by Media Tools' own exporters (`make_fixtures.py`). Serve the repository folder over http and open the page to
  run them.
- `Premiere Importer/test/panel.test.html`: the real panel started the way Premiere's plugin engine starts it (no
  `Option`, no `replaceChildren`, pretend `premierepro` and `uxp` modules, no demo mode). It checks that the menus fill,
  one click opens the file picker once, a file shows its name and timing with no sequence open, cancel and corrupt
  files keep the earlier choice, Update from sequence says what it found, the style lock and restore, a double click
  adds each caption once, a template without `TextLayer` has its graphic removed again, and the panel still starts
  with saved settings unreadable or without Premiere's modules. Run against the 1.0.0 panel, 13 of its 14 checks fail.
  Since 1.0.2 it also checks scrolling in frames 360 to 700 px high (the buttons and a long Check template report are
  reachable, the page itself never scrolls, nothing widens the panel, a refresh doesn't move what's on screen, and a
  resize keeps the scroll area at the panel's height) and that one word-timed file can be added at 4 words, again at
  2 and again in White single-word, each on its own track.
- The panel in a browser with `?demo` on a pretend 1080 × 1350 sequence, for the look.

**Not yet checked in Premiere**: inserting the templates, writing `TextLayer`, trimming, the glow, the fonts,
the "nothing else moved" check, retrying, saving and reopening, installing the `.ccx`, and scrolling in the real dock
and floating panel with a mouse wheel, a trackpad and the keyboard.
