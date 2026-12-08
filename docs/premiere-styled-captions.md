# Import Styled Captions (Premiere plugin)

One panel in Premiere that turns a Media Tools captions file into styled, timed, editable text graphics on their own
video track. From [issue #3](https://github.com/media954/church-media-tools/issues/3).

It reads any of the three files Media Tools makes:

| File | Timing | What the plugin does |
| --- | --- | --- |
| `<title> - SEND FOR SHORTS.json` from a Whisper run | every word | regroups to your **Words per caption**, half a second early for reading, as the SRT does |
| `grouped-timings.json` (in the run's review folder) | every word | the same |
| `<title> - Captions.srt` | whole captions | keeps them, or splits long ones (see below) |
| `SEND FOR SHORTS.json` from YouTube subtitles | whole captions | the same |

Needs **Premiere 25.6 or later** (the first version with these plugin tools). Setting each caption's text through the
template is documented from **27.0**; on earlier versions the plugin uses the older text format, which hasn't been
tried yet (the template check below says which one it used).

## Install

1. Get `Import Styled Captions 1.0.0.ccx` from the GitHub release.
2. Quit Premiere, then double-click the `.ccx` file. Creative Cloud installs it (it may say the plugin isn't from the
   Adobe marketplace; that's expected for a plugin made for this church).
3. Open Premiere. The panel is under **Window › UXP Plugins › Import Styled Captions** (in some versions the menu is
   **Window › Extensions** or **Plugins**).

If double-clicking doesn't install it, use Adobe's **UXP Developer Tool**: **Add Plugin**, choose `manifest.json`
inside the unzipped `.ccx` (it's a zip file), then **Load**.

## Use

1. Open the sequence the captions are for.
2. In the panel, **Choose captions file…**. It shows the file, its timing, the first caption and where it will go.
3. Set the look: **Words per caption** (4 by default; 1 shows one word at a time), **Text colour** (white by default)
   and **Black box behind text** (on by default). The preview shows the first caption at the sequence's shape.
   The plugin remembers the look.
4. Choose where file time 0 goes: **the sequence start** (for a recording that starts at the start of the sequence)
   or **Start at playhead**. If the captions run past the end of the sequence, the panel says so first.
5. **Add captions**. They go on a new video track above everything else; nothing else in the sequence changes. The
   panel says how many it added and on which track.

Each caption is a separate text graphic: double-click it in the Program Monitor to fix a word, or drag its ends.

### Files with no word times

An SRT, or a transcript from YouTube subtitles, only has times for whole captions. Choose:

- **Keep original timing**: one graphic per caption, exactly as the file times it. Captions with more words than the
  limit are counted in the panel.
- **Split approximately**: long captions are cut into pieces of at most the limit, inside the caption's own time,
  each piece getting time in proportion to its letters. These times are estimates; check them by ear.

### If it stops part way

Click **Add captions** again with the same file and settings. Every caption carries a short code in its name (for
example `Caption 0012 [mt1a2b3c4d]`), so the plugin finds the ones already made and adds only the rest, on the same
track. It never doubles a caption.

Before adding anything, the plugin checks the whole file: times, lengths, overlaps and text. A file it can't use
stops with a message and the sequence isn't touched. After the first caption it checks that no other clip moved; if
one did, it removes that caption and stops.

## Making the caption templates

The plugin places a Motion Graphics template for each caption. Templates can only be exported from Premiere, so this
is done once, on a Mac with Premiere, before the plugin is packaged:

1. Make a 1920×1080 sequence. With the **Type** tool, click in the Program Monitor and type `Caption`.
2. In **Properties** (or **Essential Graphics › Edit**): font **Arial**, style **Bold**, size **60**, fill **white**,
   **Center align text**. Under **Align and Transform**, centre it horizontally and set its vertical position to 80%
   of the height (864).
3. Turn on **Background**: black, opacity 100%, size about 20.
4. Select the graphic, choose **Graphics › Export As Motion Graphics Template…**, name it
   `Media Tools Caption - Box`, destination **Local Drive**, and save it into `Premiere Importer/plugin/templates/`.
5. Turn **Background** off and export again as `Media Tools Caption`.
6. Run `python "Premiere Importer/build.py"`. It makes `Premiere Importer/dist/Import Styled Captions 1.0.0.ccx`.

## Check the template (the prototype from the issue)

The first time on a Mac, and after a Premiere update, open the panel, expand **Check the template** and click
**Check template**. It:

- records the Premiere version and the sequence's size, frame rate and start timecode;
- adds two test captions at the playhead on a new track (yellow with a box, white without) and asks for an exact
  length of two seconds;
- reports the frames it asked for and the frames Premiere gave, which text and colour parameters it found, and
  whether any other clip moved.

Then by hand: edit one test caption's text, save, close and reopen the project, and check both are still editable.
Delete the test captions. Note the Premiere version and the result in the issue.

## Checked so far

On Windows, without Premiere (there's no Premiere on the development PC):

- `Premiere Importer/test/core.test.html`: 26 checks of reading, grouping, frames and retries, on files made by Media
  Tools' own exporters (`make_fixtures.py`): every word kept in order at 1 to 12 words, captions early by the reading
  lead, whole frames at 29.97, 25 and 24 fps with no overlaps, words landing on the same frame, placement at the
  playhead, the fit warning, validation, retries without duplicates, and clear messages for unusable files. Serve the
  repository folder over http and open the page to run them.
- The panel itself, opened in a browser on a pretend sequence: file details, timing choices, warnings, the preview
  and remembering the look.

**Not yet checked in Premiere**: inserting, trimming, setting text and colour, the box templates, the "nothing else
moved" check, retrying, saving and reopening, and installing the `.ccx`. The templates don't exist yet. Run the
template check above and report what it says before using the plugin on a real project.
