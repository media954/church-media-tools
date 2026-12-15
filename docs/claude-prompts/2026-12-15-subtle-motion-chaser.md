# VF Media 1.37.0 follow-up — Home time tracking, motion and direct Chaser actions

Claude, pick this up on check. Implement and test these refinements on current main. Follow the repo release rules. Mark likes the new motion and finds the app much smoother. Keep that feel and the current layout. The lettering draws too much attention, the occasional slide catches, and task buttons ask for a second click.

## Home · Jibble time tracking

Build the complete interaction now using a local time log. Make it feel like a first-party part of VF Media. Jibble is for time tracking only. Keep the existing task and calendar sources independent.

### Layout and copy

Place a compact control at the upper right of Home, aligned with Today. Use the existing type, palette, focus styles and spacing. Keep Chaser as the main list and Upcoming secondary. Avoid a separate card, large logo, gradient, extra tab or floating controls. Use tabular digits and reserve enough width for the longest state so the header stays still as seconds change.

Show “Jibble · Local only” alongside the action, legible before the first click. A small disclosure opens an anchored summary with “Saved on this Mac. Record your hours separately in Jibble.” Keep the qualifier visible in every state. No connected badge, fake employee data or sync success. At compact widths, move totals into the summary first, then let the control sit below the heading if necessary. Keep status and the primary action visible.

| State | Header | Actions |
| --- | --- | --- |
| Off the clock | Today’s net hours | Clock in |
| Working | Live net session time, e.g. 01:24:08 | Clock out · Start break |
| On break | On break and elapsed break time | Resume · Clock out |

The summary shows today and this week, worked time and breaks separately, with the current session start and today's actual entries. Start empty. Allow multiple shifts. Keep actions one click with no confirmation dialog. Give a quiet inline response and prevent duplicate transitions from rapid clicks. Make the disclosure keyboard accessible with Escape and focus return. Use text in addition to color. Announce state changes without reading every tick aloud.

### Local behavior and integration boundary

- Use a small time-tracking interface with a local implementation, separate from rendering. Store only the necessary timestamps in app-private local storage. Restore the active shift or break after relaunch. Derive elapsed time from timestamps through sleep and tab changes. End an open break on clock-out and exclude breaks exactly once. Split intervals at local day and week boundaries using Calendar’s week convention. Keep elapsed durations accurate across daylight saving changes.
- Commit transitions atomically. On a failed save, retain the last valid state and show a concise retry option. Update only the visible clock text while ticking. Dispose of tickers on navigation. Never rebuild the dashboard or disturb a running slide every second.
- No Jibble API calls, credentials, web scraping, embedded login, Slack commands, phone sync or queued uploads. Never submit local history automatically when an official connection arrives. Keep time entries out of logs, analytics, task lists and calendar events. Existing unrelated integrations continue normally.
- Test with a controlled clock across two shifts, repeated breaks, clock-out during a break, rapid input, relaunch, sleep, midnight, week rollover and write failure. Example test only — start at 09:00, break 10:00–10:15, stop at 11:00. Expect 1h 45m worked and 15m break. Assert zero external time-tracking requests. Capture compact and fullscreen Home in all three states using synthetic data.

## Preserve the task and calendar boundaries

Keep My Tasks restricted to assigned Chaser tasks from the existing workflow. Calendar combines events and dated task deadlines. Dated Slack mentions belong only in a private “For review” state when an authorized source exists. Keep that dependency documented if unavailable. Never invent mentions, promote them to assigned tasks or write them to a shared calendar.

## Let the content lead

In Media Downloader/assets/interface.js, tune LETTERS and letters(). Today the horizontal movement inherits the view's full x displacement, then adds up to 48 px of spread. A title can keep moving for 1200 ms against a 540 ms slide. Keep the directional ripple and soft landing. Make the heading readable almost immediately and let it settle quietly.

- Start with about 900–1000 ms sideways and 800–900 ms vertically, 30–40 ms stagger, .10–.12 tracking capped at 20–24 px, 3 px rise and 320–380 ms to full brightness at the tail. Treat these as visual starting points. Check both entry and exit. Avoid dragging the title away from its content.
- Keep the existing easing and direction. Try a small reduction in slide travel if needed (34 → 30 px sideways, 6 → 5 px vertically). Preserve the current rhythm. Compare adjacent and distant tabs, Today, My tasks, Calendar month and week headings, long project names and Settings. No weight shift, flash, double title or snap. Preserve reduced motion, semantic headings and focus.

## Find the intermittent hitch

Profile before and after with the same synthetic data. Use a real-time clock for frame timing. Exercise cold and repeated transitions at 760×620 and fullscreen, including a large task list, Calendar, quick reversals and clicks during the letter tail. Record worst frame gaps and where they occur. Distinguish browser measurements from native WKWebView observations.

Inspect outgoing content.cloneNode(true) before offscreen pruning, per-row bounds reads, glyph Range measurements and two animations per glyph. These are leads, not a diagnosis. Check for synchronous layout between writes, overlapping renders and leftover layers on interruption. Optimize measured costs. Keep the final clicked view active, the dock responsive and all temporary layers cleaned up. If native reproduction is unavailable, give ChatGPT a short Mac retest sequence and state what remains unverified.

## One deliberate action per Chaser update

In Media Downloader/Chaser.swift, handle currently calls confirm.runModal() after validating the mutation. Remove that NSAlert for acknowledge, complete and reschedule. Clean up unused prompt fields, strings and comments. Preserve credential entry, OS permissions and unrelated dialogs.

- Cover Home, My tasks, Calendar, detail menus, checkmarks and keyboard activation. Check assets/dashboard.js chaserActions, chaserControl and sendChaser callers. A click on a due-date shortcut commits it. A custom date commits once on explicit submission. Opening a picker or navigating a row never writes.
- Preserve trusted bridge and account checks, valid assigned-row checks, allowed actions, date validation, payloads, snapshot invalidation and refresh coordination. Prevent duplicate sends while pending. Keep quiet inline feedback. Show success only after server acceptance. Keep failed or uncertain updates visible with a recovery path and avoid automatic retries. Approvals stay in Slack.
- Test with stubs only. Verify one request per action, no confirmation, double clicks, refresh races, invalid or stale rows, network failure and rejection. Never mutate real tasks.

## Verification and handoff

Run Swift Chaser tests and the full Python/browser suites, including nav, Home and Calendar. Update motion assertions to protect the new behavior and retain interruption, cleanup and reduced-motion coverage. Check Chromium and WebKit. The previous Calendar run on 8824acb was cancelled. Keep [issue #6](https://github.com/media954/church-media-tools/issues/6) open until the compact live resize passes without forcing a redraw.

Update the roadmap with the revision, evidence, remaining risks and next owner. Push to main and verify the exact remote build. Hand off a compact and fullscreen Mac checklist to ChatGPT.
