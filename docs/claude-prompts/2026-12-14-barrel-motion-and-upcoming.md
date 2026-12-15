# VF Media · Barrel motion and readable Upcoming

Implement this follow-up to 1.35.0. Inspect current main first. Keep the existing visual design, wording, task actions, calendar and data sources. Barrel is our internal name for the bottom navigation on Home and its destinations. Keep it out of user-facing labels.

## Make the whole view sway

Review Media Downloader/assets/interface.js and the navigation callers. Currently the destination is committed before the entrance, dock moves diagonally up every time, and settle drops only 14 px against a 45 px rise. An icon trail and staggered blocks alone cannot communicate a continuous handoff.

- Home → any Barrel button. The selection reacts immediately. Move Home up and carry the destination up from below in one flowing gesture.
- Barrel → Home via active button, Home, Back or Escape where supported. Reverse that path. The outgoing view moves down and Today glides down from above into place. Give the return comparable weight and travel.
- Barrel → Barrel. Sway sideways directly between destinations in visual button order. Selecting a button to the right brings its page in from the right as the old one yields left. Mirror going left. Add a shallow arc that levels out naturally. Never flash Home or replay a vertical launch between siblings.
- Anchor the navigation. Keep the active underline visible on Home and moving in sync with selection. Preserve top tab behavior. Let the heading lead the body slightly while both follow the same curve. Avoid a bounce, a pause in the middle, or a separate flying icon competing with the page.
- Use one interruptible timeline. Start around 400–460 ms at default speed with gentle acceleration and a longer deceleration. Tune by watching on Mac. Retarget from the visible pose on rapid input. Commit selection immediately, keep outgoing visuals inert and hidden from accessibility, and clean up on cancellation. Avoid expensive full-window captures and repeated layout reads.

## Give bold titles individual letter motion

Replace the intact-heading restriction for main display titles only. Inventory every destination, including Today., the download heading and Make captions. Keep the final copy, punctuation, word order, kerning and line breaks exactly as designed. Arrival order is independent of reading order.

- Home → download. The final **o** in **Video** moves first, then e, d, i, V in a tight overlapping ripple. **Download** follows as the second word, with its letters moving separately too. Keep every letter in its own final horizontal slot during a vertical arrival. Never type out or rearrange the string.
- Generalize from the trailing word and trailing letter for other headings. For Today., start with y and let the period settle with the word. Reverse the outgoing sequence on the way back and give the incoming Home title its own downward ripple. Mirror sideways motion with direction. Use roughly 12–20 ms between characters and 70–100 ms between word starts, bounding total stagger so long titles finish with the view.
- Use grapheme clusters and preserve one accessible heading. A temporary aria-hidden visual layer measured against the real heading is fine. Keep icons, controls, body text and task rows intact. No duplicate visible text, layout shift, stale letters or replay on data refresh. Respect speed, distance, app and system reduced motion. Reduced motion shows the final state immediately.

## Make Upcoming readable before clicking

In assets/dashboard.js, upcomingLine currently requests four dates, renders only d.first on the first date and opens a single-day filter. In dashboard.css, .hubUpcomingTitle clips at 26ch and disappears on narrow layouts. Check the shared task row clamp and available-height calculation too.

- On Home, show complete task titles for the nearest upcoming date, including multiple tasks that day. A title beginning “Remember we have a team …” must wrap through the last word without a click or hover. Keep the section quiet and compact. Use just the task text under a simple date heading. No extra metadata, description panels or badges. Keep Today and overdue actions reachable, allowing scrolling when necessary.
- Make Upcoming itself open the entire future list using My tasks’ Upcoming filter, clearing stale day, search and acknowledgment restrictions. Show all open future assignments for the current user, including those weeks or months away. Earliest due date first, progressively later as you scroll down. Keep same-day order stable. No four-date cutoff. Exclude today, overdue, completed and undated tasks. Keep existing individual task actions accessible.
- Full titles wrap in both views at every width. Check source mapping if the stored title itself is shortened. Use the complete task text available from the source without inventing missing words or adding unrelated message history.

## Verify before handing back

Extend Media Downloader/test/nav.test.html and home.test.html, updating obsolete intact-title and count-only expectations. Run relevant project checks. Verify intermediate letter order, both sideways directions, reverse travel, rapid changes, resize, reduced motion, keyboard focus and cleanup. Test a long sentence, multiple tasks tomorrow, a fifth date and a task two months away. Check 760×620 and fullscreen. Watch Home → download → another Barrel tab → Home in WKWebView at normal speed and slow playback if available. Report which checks ran and clearly flag any Mac review still pending. Preserve unrelated changes.
