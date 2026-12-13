# What gets highlighted, tab by tab (a plan to approve, not built yet)

The aim is that each screen has **one thing that draws the eye: the next thing to do**. Everything else stays
quiet until you point at it. Today the accent colour is spread around: selected tabs, links, chips and some
headings all use it. This plan limits the accent to four jobs.

## The four kinds of highlight

| Kind | What it's for | How it looks |
|---|---|---|
| **Primary** | The one next action on the screen | Solid light button (ink on white), the only one in view |
| **Accent** | Where you are, and what's live or chosen | Accent text or icon, accent-tinted surface, or a 2 px accent bar |
| **Warning** | Something late or failing | Coral text (`--danger`); never a filled red box |
| **Quiet** | Everything else | Muted text; a border and slight lift on hover |

Rules:

- At most one primary button visible at a time. If two show (for example Download and Update now), one turns
  quiet.
- Accent marks state, not decoration: the current tab, today's date, a running job, the selected recording, and
  the update dot.
- Lines (dividers) stay `--line`. A line only gets the accent when it marks where you are (the tab underline,
  the edge of the active row).
- Words: bold for names you scan for (task, file, service). Muted for dates and meta, except a due date that is
  today (accent) or overdue (warning).
- Hover never brings in a new colour. It lifts, tints the surface, or turns the border to `--line-strong`.

## Top bar

- **Current tab:** accent icon, ink label, and the pill. This is already in place; keep it.
- **Gear dot:** an accent dot only when an update is waiting. Added in 1.27.0.
- **Running job:** the Download tab icon turns accent and pulses gently while something downloads or
  transcribes, so you can see work in progress from any tab. *New.*

## Home

- **Primary:** "+ New task". That's the only filled button on Home.
- **Tasks:**
  - Title in bold ink.
  - Project in muted text.
  - Due: overdue is coral, today is accent, otherwise muted.
  - Checking a task off greys out the whole row.
- **Section labels** (Overdue / Today / Upcoming): small capitals. "Overdue" is coral only when it has rows.
- **Coming up:**
  - The service title in bold.
  - The readiness meter fills with the accent.
  - A finished checklist shows an accent check by the title.
- **Dock:** the icons stay muted; the hovered one floats up and turns ink.
- **Calendar:**
  - Today has an accent outline.
  - A day with items gets an accent dot.
  - The selected day gets the accent surface.
- **Full screen:** the panel headings are quiet small capitals, with a chevron that slides on hover. No accent
  on them.

## Download

- **Primary:** Download, which shows once a link is pasted. Before that, the paste field is the focus: an accent
  focus ring and a placeholder that says what to do.
- The **format choice** (Video / Audio / Captions) uses an accent surface for the chosen one and quiet for the
  rest.
- **While it runs:** the progress bar is accent, and the percentage is ink and tabular. Cancel is quiet, and
  coral on hover.
- **When it's done:** a single "Show in Finder" button becomes the primary for 10 seconds, then turns quiet.
- **Errors:** a coral first line saying what went wrong, then a muted line with the fix. No red box.

## Captions

- **Primary:** Make captions, or Set up transcribing until that's done. Use the Latest and Choose file stay
  accent-tinted, never solid.
- **The chosen recording:** the file name in bold ink and the drop area's border in accent. Before a recording
  is chosen, the border is dashed and quiet.
- **Show early by:** the value in ink, the − and + quiet, accent on hover.
- **Fold-outs** (Recent recordings, Set the caption look): quiet; only the chevron turns accent on hover.
- **Finished:** the output files list with the SRT name in bold and "Open in Premiere" as the primary.

## History

- **No primary**, because History is for looking things up.
- The **search field** gets an accent ring when focused, and matching words in titles get an accent underline
  while searching. *New.*
- **Rows:** the title is bold ink and the source and date are muted. "Load again" and "Show in Finder" are
  quiet, with the border turning `--line-strong` on hover.
- **Scroll bar:** quiet, and accent while dragging (as built in 1.27.0). The "1–9 of 40" readout stays muted.

## Settings

- **Primary:** Update now, only when an update is waiting. Otherwise "Check for updates" is quiet.
- **Section labels** (Updates, Downloading, Appearance, About): muted small capitals.
- **The download engine box:** folded away and quiet. It opens on its own, with coral text, only when the
  engine failed.
- **Sliders:** the rainbow track is the only colour; the knob shows the colour you picked. Reset links are
  quiet and only show when the value isn't the default.

## What would change in code

Mostly CSS, plus three small script changes:

1. The running-job pulse on the Download tab icon (`interface.js` sets `body.busy`).
2. Today/overdue colours on due dates (`dashboard.js` adds a `due-today` class next to the existing
   `overdue`).
3. Match underlining in History search.

Check first: where do two primary buttons show at once today? Settings with an update waiting, next to the
Download button, is the one known case.
