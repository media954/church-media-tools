# Import Styled Captions (Premiere plugin)

One panel in Premiere that turns a Media Tools captions file into timed, editable caption graphics on their own video
track, in one of the editor's two styles. From [issue #3](https://github.com/media954/church-media-tools/issues/3).

**What works today (2.8.7), shortest route first:**

| Package | Add as | What you get | Checked on |
| --- | --- | --- | --- |
| CEP panel (`Import Styled Captions 2.8.7 (CEP).zip`, Window › Extensions) or UXP plugin (`.ccx`) | **Graphics, one per caption** (default) | a Premiere text graphic per caption on a new video track, in the style's font, size and box, timed to its words; retype any of them with the Type tool | Premiere 26.2.2 Windows, CEP panel: 3 captions placed, timed, named and shown, with a template made in 26 standing in for the styles. The styles themselves need Premiere 27: not yet run on the Mac |
| CEP panel | Captions track | every caption, timed, on a Subtitle captions track; the SRT is in Desktop › Styled Captions | Premiere 26.2.2 Windows (2.1.2, 2.2.0) |
| UXP plugin | SRT file to import | an SRT you save, then File › Import and drag onto the timeline at the start | Premiere 27 Mac (2.2.0): save and import |

**How the graphics get their words (from 2.3.0).** A script can't change the words of a template made in Premiere once
it is on the timeline: its Source Text comes back as stored data, not text (see "What was checked"). But Premiere
places a template file with whatever words are stored in it. So the panel writes **a copy of the style's template for
each caption, with that caption's words in it**, and places the copies one by one. Nothing else in the template
changes: the font, size, colour, box and position are the editor's own. Each graphic on the timeline is an ordinary
Premiere text graphic.

- The copies go in the panel's own data folder (`Media Tools/Caption graphics` in the user's Application Support or
  AppData folder for the CEP panel; the plugin's data folder for UXP). Each import clears the copies of earlier ones.
  Premiere keeps nothing from the file once the graphic is placed: the project gets no extra items.
- `build.py` prepares each template for this (`plugin/templates/kits.js`): every file in it, and its project file
  split around the one text record that holds the template's sample words. The panel (`plugin/mogrt-words.js`)
  writes the new words into that record, then stores the files again as ZIP and gzip without compression. No
  unzipping is needed when the panel runs.
- The two styles were exported from **Premiere 27**. Premiere 26 can't place them (it stops with "Unknown exception"),
  so on Premiere 26 the panel says so before adding anything and points to Captions track or SRT file.
- **Text colour** is hidden from 2.3.0: Premiere-made text graphics have no colour control a script can reach, so
  the graphics keep the style's own colour. Change it afterwards in Properties if needed.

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
| word timings | a Whisper run (the Media Tools files, or any Whisper JSON: transcript.json, WhisperX, whisper.cpp, Hugging Face), or YouTube automatic subtitles | regroups to the panel's words per caption, each on the frame its first word is spoken |
| whole-caption timing | any SRT, or a transcript from uploaded YouTube subtitles | keeps the captions, or splits long ones (see below) |

Word-timed files give the accurate result, especially for one word at a time. **How many words each caption shows is
chosen here, in the panel** (Media Tools no longer has that setting): the Premiere file keeps every word time, so the
same file can be added again at another setting without transcribing again. Each import goes on its own new track.

**Two ways to run it (from 2.0.0).** The same panel comes as:

- **the CEP panel** (`Import Styled Captions 2.8.7 (CEP).zip`, **use this one**). It works in Premiere 2022 (22.0) or
  later, including 2026 and 2027 (the styles need 27). Add as: **Graphics** (the default) or **Captions track**, which
  writes an SRT, imports it and puts the captions on a Subtitle captions track (ExtendScript `createCaptionTrack`).
- **the UXP plugin** (`.ccx`). Add as: **Graphics** (the default) or **SRT file to import**, which saves the SRT for
  you to import and drop on the timeline by hand. It can't make a captions track.

CEP panels still load in Premiere 2026 and 2027; Adobe's reported plan is not to remove CEP before about 2029.

**Add as (CEP panel from 2.1.0, UXP plugin from 2.2.0; Graphics the default from 2.3.0).** A row at the top of
Placement picks what Add makes:

- **Graphics, one per caption** (the default). A template copy per caption, as above, on a new video track above
  your clips. Each graphic is named *Caption 0001 [mt…]*, so an import that stopped part way carries on with only the
  rest, and the same import isn't added twice.
- **Captions track** (CEP panel only). The panel writes the captions as an SRT, on the captions' own frames. It saves
  the SRT in a **Styled Captions** folder on the Desktop (in Documents if there is no Desktop folder), imports it,
  and makes a Premiere captions track from it on the open timeline (ExtendScript `createCaptionTrack`, as
  subtitles).
  - The look comes from Premiere: select the captions track and pick a saved **Track Style** in Properties, which
    styles every caption at once.
  - The SRT's name carries the import's code (*Styled captions, Gold with black box [mt…].srt*). Its project item is
    found by its file, not its name. When it's already in the project, the panel can't tell whether those captions
    are still on the timeline (scripts can't see captions tracks), so it adds nothing and says so; **Add again
    anyway** puts them on again from the same item. A captions track Premiere refused is made on the next Add.
  - The open timeline is checked again just before; if it changed, the panel stops.
  - If the timeline already has a Subtitle captions track, Premiere puts the captions on it and replaces captions at
    the same times (History: Overwrite). Edit › Undo brings them back.
- **SRT file to import** (UXP plugin only). It saves the SRT where you pick and says how to put it on: File › Import,
  then drag it onto the timeline at the very start. With Start at Playhead the playhead is already in the times, so it
  still goes at the start.

## The two styles

The editor designed both in Premiere 27 and exported them as Motion Graphics templates: 1080 × 1350 (4:5), each with
one editable text control named `TextLayer`. The plugin places one copy per caption with the words written in; the
font, colour, box and position stay exactly as exported.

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

**Text colour (2.0.0 to 2.2.1).** Sky Blue and Soft Coral were offered under Style, set through a template colour
control named *Color*, *Colour* or *Fill*. The two styles have none (their fill colour isn't anywhere a script can
reach), so from 2.3.0 the menu is hidden and every caption keeps its style's colour.

## Install

### The CEP panel (recommended, from 2.0.0)

1. Download [`Import Styled Captions 2.8.7 (CEP).zip`](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.7%20(CEP).zip)
   and unzip it. Inside are an `Import Styled Captions` folder and two install scripts.
2. Quit Premiere.
3. On the Mac, double-click `install-mac.command` (if macOS says it can't check it: right-click it › **Open**). On
   Windows, right-click `install-windows.ps1` › **Run with PowerShell**. No administrator password is needed.

   The script copies the folder to your user's CEP extensions folder
   (`~/Library/Application Support/Adobe/CEP/extensions` on the Mac, `%APPDATA%\Adobe\CEP\extensions` on Windows) and
   turns on Adobe's `PlayerDebugMode` for CEP 9–13, for your user only. That setting lets Premiere load panels that
   aren't sold through Adobe's store. It applies to every such panel, so only install panels you trust.
4. Open Premiere: **Window › Extensions › Import Styled Captions**.

**Updates.** The panel checks this repository when it opens, like the UXP plugin. In the CEP panel, **Update to X**
opens the new zip in your browser: unzip it, run its install script again, and restart Premiere.

### The UXP plugin

1. Download [`Import Styled Captions 2.8.7.ccx`](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.7.ccx)
   (it's kept in the repository at `Premiere Importer/release/`). From a terminal on the Mac:
   `curl -L -o "$HOME/Downloads/Import Styled Captions 2.8.7.ccx" "https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.8.7.ccx"`
2. Quit Premiere, then double-click the `.ccx` file. Creative Cloud installs it (it may say the plugin isn't from the
   Adobe marketplace; that's expected for a plugin made for this church).
3. Open Premiere. The panel is under **Window › UXP Plugins › Import Styled Captions** (in some versions the menu is
   **Window › Extensions** or **Plugins**). After the first time, open it from the same menu.

If double-clicking doesn't install it, use Adobe's **UXP Developer Tool**: **Add Plugin**, choose `manifest.json`
inside the unzipped `.ccx` (it's a zip file), then **Load**.

**Updates (from 1.0.4).** When the panel opens it checks this repository for a newer plugin. If there is one, the
version in the header becomes **Update to X**. Click it: the panel downloads the `.ccx` and opens it, and Creative
Cloud installs it; then close and reopen the panel (or restart Premiere). If it can't open the installer, it opens
the download in the browser instead; double-click the downloaded file. **Troubleshooting › Check for updates** checks
by hand. Nothing installs without that click.

## Use

The panel is one column, made for a narrow dock. Top to bottom:

- **Styled captions**, with the timeline it will write to underneath (**Timeline · name**), or **Open a timeline in
  Premiere**. It follows the timeline by itself: when the panel opens or gets focus, and every two seconds while idle.
- **Caption file**: **Choose caption file…**. Once chosen, the file name with **Change**, and a short count such as
  *Premiere Captions · 21 captions · word timing*.
- **Style**: *Gold with black box* or *White single-word*, with a small sample of the first caption. Gold with word
  timings shows **Words per caption**; White shows *One word at a time*. **Text colour** is directly under it (see
  *Text colour* above).
- **Start at**: *Timeline start* (the default) or *Playhead*. With Playhead the panel shows the time it will start at.
- **Add N captions to timeline**. Progress, the result (for example *Added 21 captions on V3.*) and any error appear
  right under it. While adding, **Stop** stops after the current caption.

Open the timeline the captions are for (a 1080 × 1350 short is what the styles were designed for; another shape
works, and the panel reminds you to check size and position), choose the file, then click Add. If the timeline
changed since the panel named it, Add writes nothing, shows the new name, and asks you to click again. The plugin
remembers the style, words and placement.

**Which track.** Captions go on the first empty, unlocked video track above all your clips, or on a new track at the
top if there is none. They never go on a track with clips. After the first caption the plugin checks that the track
gained exactly that graphic and that no other clip moved; if Premiere didn't make the new track or put the graphic
somewhere else, it takes the graphic out again, stops, and says: add an empty video track above your clips
(**Sequence › Add Tracks…**), then click Add again.

**Every caption is checked.** After each caption's text, length and name are set (in one step), the plugin reads back
its start, end, name and text from the timeline. A caption only counts as added once that matches. If anything fails
after the graphic is inserted, that graphic is removed again (checking Premiere really removed it, and leaving your
selection as it was); a graphic is only removed when the plugin knows for certain which one it made.

Each caption is a separate graphic: double-click it in the Program Monitor to fix a word, or drag its ends.

The panel scrolls inside itself (wheel, trackpad, or Tab to move between controls). At the panel's smallest size
(360 × 520) everything up to Add is on screen once a file is chosen, or one short scroll away.

### Files with no word times

An SRT, or a transcript from YouTube subtitles, only has times for whole captions. By default each caption keeps its
original time, as the file has it. Tick **Split long captions (times are estimated)** to cut long captions into
pieces of at most the words per caption, inside the caption's own time, each piece getting time in proportion to its
letters. These times are estimates; check them by ear.

### If it stops part way

The message under Add says at which stage it stopped (preflight, sequence, track, template, insert, text,
transaction, readback or cleanup), on which caption, how many were added and checked, and what to do. When carrying
on is safe, the button becomes **Add the remaining N captions**. Every caption carries a short code in its name (for
example `Caption 0012 [mt1a2b3c4d]`), so the plugin finds the ones already made and adds only the rest, on the same
track. It never doubles a caption.

Before adding anything, the plugin checks the whole file: times, lengths, overlaps and text. A file it can't use
stops with a message and the timeline isn't touched.

## Troubleshooting

At the bottom of the panel, closed until you open it:

- **Last import**: the report of the last Add (kept after closing the panel): plugin and Premiere version, the result
  and the first failed stage, the error and its code, the settings, the timeline's size, frame rate and tracks, the
  track used, and each step. **Copy details** (also under Add after a failure) copies it to share. It contains no
  caption text, no file, timeline or project names, and no file paths. If copying isn't available, the report opens
  to select and copy by hand.
- **Insert test graphics…**: the prototype check from the issue. It never runs by itself: it first names the
  timeline and asks you to confirm. Use a spare timeline. It adds one sample graphic per style at the playhead on an
  empty or new track, asking for an exact length of two seconds, with text that includes quotes, a backslash and `$`
  signs, and reports the template found, the frames asked for and given, the text control (`TextLayer` expected),
  the font against the design, whether the glow came with the white template, the template's parameters, and whether
  any other clip moved.

  Then by hand: compare both with the designs (fonts resolved, gold and box, white with glow), add the glow to the
  white one if needed, edit one caption's text, save, close and reopen the project, and check they are still editable
  and the glow is still there. Delete the test graphics and note the result in the issue.

## Packaging (after changing the plugin or a template)

1. Copy the two exported templates into `Premiere Importer/plugin/templates/`, named exactly
   `White single-word.mogrt` and `Gold with black box.mogrt`.
2. Raise the version first, in three places that must agree: `version` in `Premiere Importer/plugin/manifest.json`,
   `ExtensionBundleVersion` (and the extension's `Version`) in `plugin/CSXS/manifest.xml`, and `PLUGIN_VERSION` in
   `captions-core.js`.
3. Run `python3 "Premiere Importer/build.py"`. It makes, in `Premiere Importer/dist/`,
   `Import Styled Captions 2.8.7.ccx` and `Import Styled Captions 2.8.7 (CEP).zip` (the folder plus
   `install-mac.command`, kept executable, and `install-windows.ps1`, from `Premiere Importer/install/`). It refuses
   if a template is missing or the two manifests disagree.
4. Copy both into `Premiere Importer/release/`, replacing the old ones, so the download links and the panel's update
   check find them.

## Checked so far

The two templates in `Premiere Importer/plugin/templates/` are the editor's exports from Premiere 2027 (made at
59.94 fps; that doesn't matter, the plugin sets every caption's length). Their definitions confirm: 1080 × 1350, one
text control `TextLayer` (Premiere's text type), fonts Coolvetica-Regular (gold) and BebasNeue-Regular (white), and no
effects. Their font and size are locked in the template, which is what keeps the design intact.

On Windows, without Premiere (there's no Premiere on the development PC):

- `Premiere Importer/test/core.test.html`: checks of reading, grouping, frames, the two styles and retries, on files
  made by Media Tools' own exporters (`make_fixtures.py`). Serve the repository folder over http and open the page to
  run them.
  Since 1.0.3 it also checks writing older (JSON) template text structurally, with quotes, backslashes and `$`
  patterns kept exactly; reading text back; turning any thrown value into a message and code; and taking names and
  paths out of shared details. Since 1.0.4 it also checks finding text in a value wrapped more than once (MogrtText
  by class or `setText`, or JSON), describing values for the report, telling a read failure, an unsupported format
  and a missing control apart, and comparing versions for updates. 40 checks.
- `Premiere Importer/test/panel.test.html`: the real panel in a 360 px frame, started the way Premiere's plugin
  engine starts it (no `Option`, no `replaceChildren`, no demo mode), with a pretend `premierepro` and `uxp` that
  have tracks with clips, locked tracks, a selection, transactions and a clipboard. These are browser mocks, not
  Premiere. 35 checks, including: one cue, then many (double-clicked: each once; again: nothing added); a timeline
  opened after the panel, and a switch, followed by themselves; a changed timeline making Add stop and name it;
  Playhead placement with its start time; Stop and carrying on; occupied and locked tracks never used; a host that
  doesn't make the new track and drops the graphic onto media (taken out, the track error, nothing left); an
  ambiguous match never deleted; no `TextLayer`; text that reads back wrong; a failed transaction on caption 3 with
  an honest count and a retry that adds only the rest with no doubles and the editor's selection kept; Copy details
  without names, paths or caption text; the report surviving the panel closing; no clipboard; Insert test graphics
  asking first and never running by itself; and the 360 × 520 layout (spacing, sizes, Add within one short scroll,
  keyboard order, no sideways scrolling, a refresh not moving what's on screen). Since 1.0.4: 40 checks, adding the
  three text problems (each with the host's own error and every control in Copy details, nothing left behind), text
  wrapped twice, and updates (current: quiet; newer: download, written as binary, opened for Creative Cloud; no
  installer: the browser; a bad download refused; offline: silent).

**Real Premiere results** are kept apart from these. On 27.0.0 (the Mac, issue #3), 1.0.3 inserted the Gold graphic
on V3 but stopped at text on caption 1 ("no editable text (TextLayer)"). 1.0.4 now reports which of the three it is,
with every control's names, value type and any read error. On 27.0.0 (the Mac), 1.0.4's report showed the inserted
Gold graphic exposes only Opacity, Motion and Vector Motion: 20 controls, none of them text, and no template
component. Adobe documents text editing (`MogrtText`, 27.0) only for After Effects-authored templates, with text, font,
size and faux styles but no colour; there is no API for Type tool graphics. So the Premiere-authored templates can't be
filled in by a plugin; the route is rebuilding Gold and White in After Effects with Source Text (and a colour control)
exposed. Since 1.0.5 the panel says this directly, and **Insert test graphics** saves its report apart from the last
import (Troubleshooting › **Copy test report**). Premiere 2026
(26.2.2) is now on the Windows PC, but without Creative Cloud or the UXP Developer Tool there is no supported way to
load the plugin there yet, so nothing has been run in it.
- The panel in a browser with `?demo` on a pretend 1080 × 1350 sequence, for the look.

### Before 2.0.0 (the UXP plugin)

**Not yet checked in Premiere** (no Premiere on the development PC, on Windows or Mac): installing the `.ccx`;
inserting the templates and whether `insertMogrtFromPath` makes the new track (the plugin now checks and says so if
not); writing and reading back `TextLayer`; trimming; locked-track detection (`isLocked` is used when Premiere offers
it); restoring the selection after a removal; the automatic timeline refresh; Copy details (clipboard permission);
the glow and fonts; saving and reopening; and the real dock at 360 × 520 with a mouse wheel, a trackpad and the
keyboard.

### 2.0.0 and 2.0.1: the CEP panel

**Mock tests (Windows PC, browser, not Premiere):** `core.test.html` 41 of 41 pass, adding the text colours (style
default, the two accents, hex and RGB, an unknown colour falling back). `panel.test.html` 49 of 49 pass, adding:

- the colour menu: under Style, named, in the sample and its glow, remembered;
- the UXP plugin refusing a colour before inserting anything;
- the CEP panel driving the **real `host.jsx`** through a pretend ExtendScript Premiere (`app`, `qe`, `Time`,
  `importMGT`, `getMGTComponent`):
  - one cue: text with quotes, backslash and `$` written into `textEditValue` with the run length matched and the
    rest of the value kept; frames, name, and the other clips untouched;
  - a full file on a new track, and adding again adds nothing;
  - a colour through a Fill Color control (Soft Coral = 255, 156, 136), on its own track with its own code;
  - no colour control: taken out, nothing left, a plain message;
  - Insert test graphics naming the CEP route and showing the text value as Premiere stores it;
  - an update opening the CEP zip.

**Real Premiere (Premiere Pro 26.2.2, Windows PC, 8 Dec 2026), kept apart from the mock results above:**

- `install-windows.ps1` worked: the panel showed under Window › Extensions, read the open timeline and found both
  templates.
- **The two real templates don't load in 26.** They were saved by Premiere 27 (project version 46); 26 reads up to
  45, and `importMGT` stops with "Unknown exception [1]". Expected to load in 27 on the Mac; not checked there yet.
- With a template made in 26 for the test, `importMGT` placed it on a new video track; cleanup took it out again and
  left the other clips where they were.
- **The words can't be set.** Once placed, a template made in Premiere is a plain text graphic:
  `getMGTComponent()` returns nothing, and its components are Opacity, Motion, Vector Motion and Text. The Text
  component's **Source Text** comes back from `getValue()` as a 1-character string. In the saved template it is a
  332-byte binary record (font, size, then the words), not the `textEditValue` JSON the panel writes. There is no
  colour control at all. Adobe's own answers say scripting text is meant for templates made in After Effects.
- 2.0.1's report now says this in plain words instead of "no text control".

**Is it fully automatic?** **No.** On real Premiere the panel places graphics but can't write the words into
templates made in Premiere, so with the current Gold and White templates every Add stops at the first caption, takes
that graphic out again, and leaves the timeline as it was. Words, times and names would be automatic only with
templates whose text scripts can reach (made in After Effects), which is set aside for now.

### 2.1.0: the captions track

**Mock tests (browser, not Premiere):** `core.test.html` 42 of 42 and `panel.test.html` 51 of 51 pass. The new
checks cover:

- the SRT: frame-exact times at 25 and 29.97 fps, CRLF line endings, tidied text, and its name;
- in the CEP panel, driving the real `host.jsx` against a pretend Premiere (`File`, `Folder`, `importFiles`,
  `createCaptionTrack`):
  - Captions track is the default;
  - the SRT is written next to the project, with a BOM, on the caption's frames;
  - one captions track is made from the sequence start, as subtitles, with no graphics placed;
  - adding again adds nothing;
  - an unsaved project uses Documents;
  - a captions track Premiere refuses ends in a plain failure;
- in the UXP plugin, graphics only.

**Real Premiere:** **not run yet.** The Add as row showed in Premiere 26.2.2. Choosing a caption file then opened
Premiere's file dialog, and the test stopped there, waiting for the owner's OK to use that dialog. `createCaptionTrack`
is documented ExtendScript, but this route hasn't placed a caption in real Premiere yet.

**Is it fully automatic?** Not claimed until a real run. The design: one click makes every caption, with its words
and times, as a captions track. The look is one by-hand step: pick a Track Style. A graphic per caption takes another
by-hand step: Upgrade caption to graphic.

### 2.1.1: the captions track, run in real Premiere

**What went wrong in 2.1.0.** In Premiere 26.2.2 on Windows, Add stopped with "Premiere didn't import the captions
file", and that message showed `didnâ€™t`. Both came from one cause:

- Premiere's `$.evalFile` reads `host.jsx` as Latin-1, so every character there above plain ASCII was mangled;
- the SRT's byte-order mark was written as that character, so the file began with six wrong bytes
  (`C3 AF C2 BB C2 BF` instead of `EF BB BF`);
- Premiere refused the file: "The file cannot be opened because of a header error".

**The fix:** `host.jsx` is now plain ASCII, with the byte-order mark and the curly quotes written as `\u` escapes.
A new panel test fails if any other character gets in.

**Mock tests (browser, not Premiere):** `core.test.html` 42 of 42 and `panel.test.html` 52 of 52.

**Real Premiere 26.2.2 (Windows), with the fixed `host.jsx`:**

- the SRT was written in `Styled Captions` next to the project and starts with the right mark;
- Premiere imported it and made a **Subtitle** captions track (C1) on the open timeline;
- the Program monitor showed the first caption, "Good morning, church.";
- running it again with the same name added nothing and said so.

That run called the panel's host step (`MT.captionTrack`) directly through the panel's debug port, with the
12-caption test SRT. It did not go through the panel's own buttons, because Premiere's file dialog couldn't be
used from here.

**Is it fully automatic?** Every caption, with its words and times, goes in as a captions track in one step. The look
is one step by hand: pick a Track Style. A graphic per caption is another: Upgrade caption to graphic.

### 2.1.2: the SRT goes on the Desktop

The captions SRT is now saved in a **Styled Captions** folder on the Desktop, so it is easy to find. Before 2.1.2 it
went next to the project, which for a project in Premiere's default place is deep in Documents. If there is no
Desktop folder, it goes in Documents instead. The done message names the folder.

**Mock tests (browser, not Premiere):** `panel.test.html` 52 of 52 pass, with the Desktop folder and the Documents
fallback checked. **Real Premiere:** not run for this change; `Folder.desktop` is standard ExtendScript.

### 2.2.0: what the December 9 review found

The review is in [docs/claude-prompts](claude-prompts/2026-12-09-fix-premiere-caption-placement.md), with
[its evidence](claude-prompts/2026-12-09-caption-placement-evidence.md). What changed:

- **The UXP plugin has a route that works.** Its graphics route always stopped at the first caption with the shipped
  templates (three runs on the Mac, all `text-missing`). It now saves an SRT by default: grouped and timed as set in
  the panel, with a byte-order mark, through a save dialog. The done message says to File › Import it and drag it
  onto the timeline at the very start. With Start at Playhead, the playhead is already in the SRT's times, and the
  message says to drop it at the start, so the offset is applied once.
- **CEP retry.** The SRT's project item is found by its file path, not its name, so an unrelated item with the same
  name is left alone. When the item is already there, the panel can't tell whether its captions are still on the
  timeline (scripts can't see captions tracks). It says so, adds nothing, and the next Add puts them on again from the
  same item, without importing it twice. A captions track Premiere refused is made on the next Add without asking.
  The message no longer tells the editor to delete the item.
- **The timeline is checked** just before the track is made. If the open timeline changed, the panel stops and says
  so.
- **The file write is checked** before importing.
- The "text couldn't be set" hint now points to Captions track or SRT file.

**Mock tests (browser, not Premiere):** `core.test.html` 42 of 42 (now with 59.94 fps SRT times) and `panel.test.html`
55 of 55. The new checks cover:

- the retry after a refused track;
- the explicit second Add;
- an unrelated same-name item;
- a timeline switch between preflight and Add;
- the UXP SRT route: its default, the save dialog, the playhead note, cancel, and graphics as the second choice.

**Real Premiere 26.2.2 (Windows):**

- **Through the panel's buttons (2.1.2):** the editor chose a caption file and clicked Add. The SRT went to
  `Desktop › Styled Captions` (the OneDrive Desktop) and the captions went on a Subtitle captions track.
- **The 2.2.0 host step, through the panel's debug port:**
  - the first run made the captions;
  - the second run found the item by its path and added nothing;
  - the explicit rebuild reused the item, with no second import;
  - a wrong timeline id was refused.
- **What createCaptionTrack does when the timeline already has a Subtitle captions track:** Premiere's History shows
  **Overwrite**. No new track appears: the captions go onto the existing track and replace captions at the same times.
  The panel's note now says so, and that Edit › Undo brings them back. Scripts can't see captions tracks, so the panel
  can't prevent this.

**Not covered:**

- the UXP SRT route in real Premiere;
- Track Style and Upgrade caption to graphic (by hand, not scripted);
- 59.94 fps or a nonzero display start in real Premiere;
- any Mac check.

### 2.2.1: what the Mac review of 2.2.0 found

The Mac results are in [the code review](claude-prompts/2026-12-09-mac-code-review-2.2.0.md) and
[the live test](claude-prompts/2026-12-09-mac-live-test-2.2.0.md). They were run on macOS 27.2.1 with Premiere 27.0.0.

**Fixed:**

- **Upgrading kept Graphics.** Settings saved by 2.2.0 or earlier still had Graphics, the route that fails, so the
  upgraded UXP plugin opened on Graphics. The saved look now carries a version. An older look keeps its style,
  words, timing and placement, but starts on this panel's working route: SRT in the UXP plugin, Captions track in
  the CEP panel. A choice made after that is kept.
- **Rows weren't hidden in the UXP plugin on the Mac.** Text colour, the empty Change card and others stayed visible.
  Hiding now also sets `display: none` on the element, instead of relying only on the `.is-hidden` CSS rule.
- **The UXP SRT had no byte-order mark.** The file began with `31` (`1`): UXP's utf8 write dropped it. The SRT is
  now written as UTF-8 bytes in binary, starting `EF BB BF`.
- **Path matching on the Mac ignored case.** On a case-sensitive volume, `A.srt` and `a.srt` are two files. Paths
  are now compared as the file system names them (`fsName`), and case is ignored only for Windows paths.
- **The second Add is an explicit choice.**
  - The message says the SRT is already in the project and that its placement can't be checked.
  - The button changes to **Add again anyway**.
  - Any change clears it: the file, a setting, the output or the timeline.
  - A captions track Premiere refused is still made on the next Add, with its own message.
- **The version labels in the docs:** the Windows run through the panel's buttons was 2.1.2, and the 2.2.0 run called
  the host step directly. The introductions no longer say the CEP graphics route fills the templates, or that UXP
  graphics come out with sample text.

**Mock tests (browser, not Premiere):** `core.test.html` 42 of 42 (now including the UTF-8 bytes) and
`panel.test.html` 59 of 59. The new checks cover:

- a 2.1.2 look starting on SRT (UXP) or Captions track (CEP), with the rest kept;
- a later choice being kept;
- hidden rows having `display: none`;
- **Add again anyway**, and any change clearing it;
- a Mac path differing only in case being treated as another file;
- the UXP SRT written as bytes starting `EF BB BF 31 0D 0A`.

**Real Premiere:** not run for 2.2.1. Still open from the Mac:

- the CEP panel's placement, retry, overwrite and Undo (Premiere 27);
- the UXP SRT dropped on the timeline;
- Track Style, Upgrade caption to graphic, and editing the result;
- playhead, 59.94 fps, nonzero start, a long file, save and reopen.

On the Mac (Premiere 27), to check 2.2.1: install the CEP panel. With Add as **Captions track**, add one cue, then a
full file, then the same file again. Pick a Track Style, and try Upgrade caption to graphic on a few captions.

On the Mac (Premiere 27), to check the graphics route (2.0.1): install the CEP panel; with a spare timeline, run **Insert test graphics…** and keep its
report (it lists every control of both templates and the text value as stored); add one cue, then a full file; open another timeline with the panel open and watch the header follow; try Playhead;
click Stop part way and carry on; lock the top empty track and add; resize the dock to its smallest; save, close and
reopen the project. After any failure, use **Copy details** and paste the report in the issue.

### 2.3.0: the words go into each caption's own template copy

The vision from issue #3 is one editable text graphic per caption on the timeline. 2.2.x reached it only by hand
(Captions track, then Upgrade caption to graphic). 2.3.0 does it in one Add.

**What the spike found (Premiere 26.2.2, Windows):**

- A template's Source Text is a binary record: a 12-byte header (its size, 0, the marker `44 33 22 11`), then
  FlatBuffers data with the font name and the words as length-prefixed UTF-8 strings that 4-byte offsets point at.
  In the White style the same string is used twice (the words and the layer's name).
- Writing a rewritten record into a placed graphic with `setValue` was accepted but showed nothing.
- **Placing a template file whose stored record holds new words works**: `importMGT` placed it as a Text graphic
  showing those words (Grace and peace to you), with no extra project items. Its `BinaryHash` didn't need changing.
- The real panel then added a 3-caption SRT this way, with the 26-made test template standing in for the styles.
  Each caption came out with its own words, timed to its frames (1.00–2.50, 2.50–4.00, 4.00–5.00 s), named
  *Caption 0001 [mt…]* and checked, on the empty V1.
- Changing a 27 template's project `Version` from 46 to 45 doesn't let Premiere 26 place it.

**The panel (2.3.0):**

- Graphics is the default in both packages, and a look saved by 2.3.0 or earlier starts on it once.
- Text colour is hidden; the graphics keep the style's colour.
- Before anything is added, Premiere 26 or earlier is told the styles need 27, with Captions track or SRT as the way on.
- Insert test graphics writes each test's words into its copy, the same way.

**Mock tests (browser, not Premiere):** `core.test.html` 42 of 42 and `panel.test.html` 54 of 54. The tests for
setting the words after placing were replaced by ones for the copies: their words (quotes, backslash, `$`), one file
per caption, earlier imports' copies cleared, a copy that can't be saved, a broken prepared template, both styles
being valid ZIPs with the record rewritten, and Premiere 26 being refused.

**Still to check on the Mac (Premiere 27):** that both styles place with their words, look like the designs and can
be retyped; a full file, Stop and carry on, playhead, 59.94 fps, save and reopen; and the UXP plugin's Graphics.

### 2.3.1: what the Mac run of 2.3.0 found

ChatGPT ran 2.3.0's UXP plugin on Premiere 27.0.0 (build 88), macOS 27.2.1
(`docs/claude-prompts/2026-12-09-premiere-2.3.0-caption-error-logs.md`):

- Gold, 1920×1080 at 23.976 fps: 21 of 21 added. The editor saw the Gold style with editable words.
- Gold, 1080×1350 at 59.94 fps: stopped at caption 9 (and in a second run at 14) with *A nullptr was dereferenced*
  while setting length and name. The half-made graphic couldn't be taken out.
- White: the first graphic didn't land as expected; nothing was added.

**White.** The text record has an empty table just before the words. A table starts with the distance back to its
vtable, here 4, and the words start 4 bytes after it, so it looked like a second pointer to them. 2.3.0 changed it
too, which damaged every White copy. 2.3.1 skips a table start (its vtable, of that size, sits right before it) and
requires exactly one pointer. A test checks that only the size header and that pointer change, for both styles.

**Gold.** The handle Premiere 27 hands back from `insertMogrtFromPath` isn't always ready. 2.3.1 looks the graphic
up again on the timeline before each try of the length-and-name transaction, and tries up to 4 times, with waits of
0.4, 0.6 and 0.8 s. Clean-up after a failure also uses a fresh lookup. A test throws the nullptr once on caption 9
and checks that every caption is added.

**Still to check on the Mac:** the same three runs with 2.3.1.

### 2.4.0: timing, Whisper files, look, logs

- Captions start on their first word's spoken time (no reading lead) and leave 0.5 s after the last word.
- Any Whisper JSON is read; see the CHANGELOG for the formats.
- White always splits to one word.
- The first-graphic check waits up to 1.5 s and reports all tracks' counts on failure.
- Troubleshooting has a Send to GitHub button that opens a prefilled `docs/claude-prompts` file to commit.

**Still to check on the Mac:** White with 2.4.0 (send the report with Send to GitHub if it fails), and the
timing against the audio.

### 2.5.0: Transcribe timeline audio

The panel exports the timeline's audio to Media Downloader's handoff folder
(`~/Library/Application Support/Victory Faith Media Downloader/Premiere Handoff/<id>/`):

| File | Written by | What |
|---|---|---|
| `timeline.wav` | panel | the whole timeline's mixed audio |
| `request.json` | panel, after the WAV | `from: "premiere"`, `audio`, `start`/`end` (seconds from the timeline start), `title`, `words` |
| `cut/<title>.wav` | app | the part asked for, 16 kHz mono |
| `status.json` | app | `working` (stage, percent), `waiting`, `done` (`captions`: the run's PREMIERE CAPTIONS JSON), `error`/`cancelled` (message) |

The app's watcher looks every 2 s, runs one request at a time, and removes handoff folders a week after their
last change. The panel follows `status.json` for up to 90 minutes, then loads the captions with Start at
**Where the audio is** (the range's first frame). Their times start at the range's start, so they land on the
words.

**Still to check on the Mac:** see `docs/claude-prompts/2026-12-09-mac-check-2.5.0.md`.

### 2.5.1: from the first Send to GitHub report

- **Leftovers:** an interrupted try can leave an unnamed, half-made graphic on the captions' track. Adding on top
  of it replaced it, which threw out the clip count check (caption 10 of 21 stopped). Before adding onto an
  earlier import's track, the panel takes out such a graphic where a caption still to add starts.
- **No new tracks in UXP:** Premiere 27's `insertMogrtFromPath` on a track index that doesn't exist yet answers
  "Invalid parameter", and the UXP API has no call to add a track. The UXP plugin now needs an empty video track
  above the clips, and says so before inserting anything.
- **Counts settle late:** removal checks wait up to 1.5 s for the count, as the first-graphic check already did.

### 2.5.2: from the Run 002 report

- **Identity, not counts:** a caption's graphic is the one clip on its track at its frame that is unnamed (or
  already has its name) and wasn't there before the insert. It is looked up afresh before every change, so a
  handle Premiere refused is never reused. Two candidates is ambiguous: stop, remove nothing.
- **Length, then name,** each its own transaction and stage. After a refusal, the panel checks the result before
  trying again.
- **Leftover ledger:** graphics a failed try couldn't take out are stored (import id, track, frame). Only those
  are removed before carrying on.
- **Transcription report:** stages are sequence, range, export, request, worker, read, parse and reload. The
  export is the whole timeline from its start. Media Downloader cuts the range, and the panel places the
  captions at the range's start, so the offset is applied once.

### 2.5.3: graphics Premiere names itself

- **No name rule:** on the Mac, Premiere gives a new MOGRT clip a name of its own. 2.5.2 only took a graphic that
  was unnamed or already had the caption's name, so it turned down every real one (0/21 Gold, 0/72 White). The
  caption's graphic is now the one clip on its track that starts on its frame. If a clip was already on that
  frame before the insert, or two clips start there, nothing is touched.
- **What the report shows:** the first graphic's frames, raw start ticks against the ticks asked for, and the kind
  of name Premiere gave it (never the name itself). A new clip on the wrong frame is reported with those facts
  and left alone.
- **Ledger:** a leftover is noted with the name Premiere gave it, and only that clip is removed later.

### 2.5.4: names Premiere undoes

- On the Mac, a "nullptr" error on White's caption 9 removed caption 9 and put caption 5's name back to
  Premiere's own, leaving its place and length alone. The cause inside Premiere is unknown.
- The panel keeps a ledger of every checked caption (exact ticks, Premiere's original name, track). After a
  failure it reports each earlier caption that changed. Before an Add carries on, it gives back a name only to
  the one clip at exactly the recorded ticks that still has Premiere's original name. It never deletes
  anything on that basis.

### 2.5.5: changes are made inside locked access

- Premiere 27 makes an action (`createSetEndAction`, `createSetNameAction`, a removal) only inside
  `project.lockedAccess`. 2.5.4 made them before the lock and failed on every first caption. They are made
  inside the `executeTransaction` callback again. A `phase` variable records making, adding or running for
  the report.
- The test mock now enforces the lock (`T.unlocked` counts attempts outside it).

### 2.5.6: fewer host calls, re-insert, final check

- `findPlaced` reads only `getTrackItems().length` until the count changes, then `getStartTime` per clip, then
  the match in full (`clipOf`). The pre-insert state is plain data (`startsOn`, no handles).
- If nothing appears in `SHOW_WAIT` (3 s) plus `LATE_WAIT` (7 s), with the track unchanged, the template is
  inserted once more. Two candidates afterwards means ambiguity: nothing is touched.
- After the run, `repairNames` plus `checkPlaced` go over every caption in the ledger (the `final` step).
- The attempt report is saved before every caption (`attempt.running`), with a timings ring of 40.

### 2.5.7: a yes is checked

- After each length and name transaction, the change is looked for on the timeline (`confirmed`,
  `CONFIRM_WAIT` 1.5 s). If it hasn't taken, it's another try. The Mac's White caption 22 kept its default
  length after a successful transaction.
- `checkPlaced` also compares a named caption's ticks with its record (`moved`).
- Panel release notes are in `Premiere Importer/CHANGELOG.md` from here on.

### 2.5.8: redo a dropped caption

- When insertCaption fails and the new graphic is gone without the panel removing it (`err.dropped`), with the
  track's starts exactly as before and every earlier caption intact, it sets `err.redo`. addCaptions then
  adds that caption again after 1 s (`REDOS` 2 per caption, `RUN_REDOS` 12 per run). Seen on the Mac: White
  caption 47, "A nullptr was dereferenced" during the length transaction.

### 2.5.9: update log

- `noteUpdate` keeps the last 30 steps of update checks and installs (`mediaTools.styledCaptions.updateLog`);
  `logsFile` adds them as "## Update checks". `fetchLatest` reads the manifest as text and retries `fetch`
  without options once if it throws.

### 2.5.10: fresh handles for the second insert

- Before the second insert of a graphic that never showed, `freshHandles(info)` gets the project, active
  sequence and `SequenceEditor` again (same guid only) and puts them on `info` for the rest of the run.

### 2.5.11: each copy its own template

- `MTMogrt.identities(kit)` finds the style's capsuleID, its source `id` and the project's `<ClipID>`s.
  `mogrtWithWords` swaps each for a new UUID everywhere in the definition and the project. It also replaces the
  BinaryHash just before the words' record with 12 random bytes and the record's length + 12 (8 hex digits).
  Until then every copy claimed the style's identity, which fits every White failure from 2.5.3 to 2.5.9.

### 2.6.0: styles of the editor's own

- **Add a style…** reads a `.mogrt` exported from Premiere with `MTMogrt.kitFromMogrt(bytes)`. It is a JS port of
  build.py's `kit()`: `readZip` (stored or deflated), `gunzip`, a puff-style `inflateRaw`, and `recordStrings`.
  It also checks authorApp `ppro`, exactly one text record holding the words the text control shows, and those
  words in definition.json.
- Styles are kept in localStorage (`mediaTools.styledCaptions.styles`):
  `[{id: 'my-…', label, oneWord, font, width, height, kit, added}]`. At start-up `loadStyles()` registers each
  with `C.addStyle` and puts its kit in `MTTemplateKits` as `${id}.mogrt`. Everything else (copies, identities,
  insert, checks) is shared with Gold and White.
- A style's preview is approximate (its font name, white, no box). The frame-size warning uses its own size.

### 2.7.0: styles from a caption on the timeline

- `selectedLook()` takes the one selected clip, reads its effects with `clipEffects()` (every component but the
  text's own; plain values only, not animated ones), and reads the saved `.prproj` at `project.path` (gzipped XML).
- `MTMogrt.clipTextLook(xml, {name, startTicks, endTicks})` finds the `VideoClipTrackItem` by its SubClip name
  (and ticks if several share it). It returns the `AE.ADBE Text` component's params and its text record
  (`StartKeyframeValue`, magic 0x11223344). `restyleKit(kit, look)` puts the record and the other text params
  into a copy of the style's kit. The caption's words are the last referenced string that isn't a font name or
  one of the style's own strings.
- New styles keep `effects`. Gold and White as updated live in `mediaTools.styledCaptions.looks`, and their
  original kits are kept in memory for Put back the original.
- `applyLook()` runs after a caption's readback: missing effects are made with
  `ppro.VideoFilterFactory.createComponent(matchName)` and appended (`createAppendComponentAction`). Then each
  differing value is set (`createKeyframe` + `createSetValueAction`), one transaction each. A failure is noted
  (`FAIL look`) and the caption stays.
- Not checked in Premiere: the project's XML holding the record inline, `project.path`, effect creation and
  value types (PointF, Color).

### 2.7.1: no TextDecoder in Premiere

- `utf8Decode(bytes, strict)` in mogrt-words.js replaces `TextDecoder` everywhere: invalid sequences, overlongs,
  surrogates and code points past U+10FFFF give U+FFFD, or null when strict (record strings). The panel test
  switch `noTextDecoder` runs the panel without one.

### 2.7.2: effect settings read back

- `applyLook` reads back every value it set and throws with up to 6 "effect › control: wanted, got" when any
  differ; the caption stays and is listed at the end. Mock switch `settingsIgnored`.
- `styleFromCaption` shows `effectCounts`, and warns above 8 added effects with repeats.

### 2.8.0: track menu, style cards, names

- `refreshSequence` keeps `seq.tracks` (`scanTracks`); `trackMenu()` lists them. `trackChoice()` (null for Next
  empty track) goes into the import id as `settings.track`, so a copy on another track is its own import.
- `styleCards()` draws a button per style from `thumb.png` in its kit, cropped to the middle band.
- `C.renameStyle`; Gold's and White's names are kept in `mediaTools.styledCaptions.names`, styles of the editor's
  own in their entry. Labels are now Classic Gold and Bold White; template files keep their names.

### 2.8.1: no text record in the saved project

- `clipTextLook` takes the record from any `Encoding="base64"` value of the text controls, else from a value with
  the same BinaryHash anywhere in the XML. Without one it returns `record: null` and `why`, and `restyleKit`
  copies the other text controls only (`textKept`).

### 2.8.2: look settings tried again

- `applyLook` sets, reads back and sets again only the settings still off, `LOOK_TRIES` (3) times in all. Mock
  switch `settingIgnoredOnce`.

### 2.8.3: effects copied as saved

- `clipEffectXml` (in `clipTextLook`) takes each added component of the clip's chain (not Text, Motion, Opacity,
  Graphic Group, Time Remapping) with every object reachable by `ObjectRef`/`ObjectURef`.
- `withEffects` (in `restyleKit`) gives them ObjectIDs after the template's highest, new UIDs and component IDs,
  lists them in the clip's chain after the text, and puts the objects before `</PremiereData>`.
- `applyLook` then finds them on the caption and only adds what's missing (API fallback, as before).

### 2.8.4: 2.8.3's template effects taken back out

- `restyleKit` no longer calls `withEffects`. `withoutEffects(kit)` removes added components (and their objects)
  from a template; `cleanCarriedEffects()` runs it over saved styles at load.

### 2.8.5: the look follows Premiere's theme

- `followTheme()` (at start) puts `theme-darkest|dark|light` on body: UXP from `document.theme.getCurrent()` and
  `onUpdated`; CEP from `getHostEnvironment().appSkinInfo.panelBackgroundColor` and `ThemeColorChanged`. A demo
  page takes `?theme=`. Premiere has no `--uxp-host-*` variables yet, so `panel.css` keeps a colour set per theme.
- No flex `gap` (UXP ignores it): margins instead.

### 2.8.6: fixes from a full review

- The picked track is stored with the resume record and in `lastPick`; `pickedTrack()` gives it back while the menu
  says Next empty, so the import keeps its id and its track.
- The handoff folder is made only for a new transcription. `request.json` is written as `request.json.part`, then
  renamed (written straight where a rename fails). A status with `unreadable: true` keeps the wait going.
- `MT.insert` refuses when another clip overlaps the caption's time. Known gap: Premiere places a graphic at the
  template's own length before it is trimmed, so a clip just after a short caption could still be cut (CEP).
- Text crosses `evalScript` as plain ASCII both ways. `srtStamp` rounds up, so a time is never just before its frame.
