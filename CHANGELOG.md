# Media Tools release notes

Each release has a number: the first part changes for a big change in how the app works, the second for new features, the last for fixes and small improvements. Settings shows the number you have, and the update check shows the newest. Builds from before 1.8.1 were named by their commit (letters and numbers like 8b08489) instead.

## 1.40.0: Fixes from a full review

- Updates: only a version whose Mac build passed is offered, and exactly that version is installed.
- Time clock: a punch that couldn't be saved is offered again after a crash, quit or update. A request that hangs no longer leaves it stuck on saving.
- Time clock: Start break is now the main button while you work, and Clock out sits beside it. An entry dated in the future can be removed.
- Quitting: a page that doesn't answer no longer blocks Quit, and a punch that is still saving is mentioned first.
- Chaser: Disconnect always sticks. A refused key offers Replace API key. A task that changed in Chaser meanwhile is never updated by mistake.
- Home: Connect Chaser shows on first use, overdue work comes first in a small window, and the page moves to the new day at midnight.
- Services: an edit, delete or checkbox always applies to the service you opened.
- Downloads: the list of links keeps its place and buttons while it runs. Cancel ends a stuck job within seconds.
- A job that fails while you're on another page stays in the bar until you've seen it.
- Captions made for Premiere no longer replace the recording chosen on Captions.
- Keyboard focus and VoiceOver: focus never gets lost when a job starts or ends, and only stages and results are read out.
- Play selection uses YouTube's plain player, and the app's page runs only its own scripts.
- Damaged settings are set aside and kept, and half-written captions files are cleaned up.

## 1.39.4: Long lists keep their place while leaving

- A scrolled list keeps its scroll as it slides away, even when the first frame is slow.

## 1.39.3: Chaser reconnects after unlock

- After a lock or sleep, Chaser reconnects on its own once the Mac is unlocked: no reopening, no Connect Chaser.
- Meanwhile Home and My tasks say "Reconnecting to Chaser" with Try now, instead of asking you to connect again.
- If the saved key truly needs permission, as after an update, there is an Allow Keychain Access button.
- The time clock always finds its place in the top bar after a resize, even if a frame is skipped.

## 1.39.2: Chaser key pasting

- Connect Chaser accepts a raw API key, a quoted key, or the full saved Media Tools Keychain value. The optional Slack ID still comes from its own field.
- A generic authentication failure now shows HTTP 401. Only Chaser’s explicit invalid_api_key response says the key was unrecognized.

## 1.39.1: Quiet Chaser startup and whole headings

- Chaser checks the login keychain in the background without opening a password dialog. If access is blocked, use Connect Chaser. A failed save leaves the previous key intact and the new connection works for this session.
- Tab headings, Home titles and Calendar dates slide together. Rapid month changes keep a single title animation.

## 1.39.0: Clock on every page, reminders, faster switching

- The time clock sits in the top bar on every page, or in its own row in a small window.
- Clock in, Clock out and Resume are the clear main button when a punch is due.
- "Ready to clock in?" shows once at the start of the day.
- Optional start and end reminders in Settings, shown in the app only.
- Quitting or closing the window during a shift asks: Clock Out, Leave Running or Cancel.
- A double click no longer clocks in and straight back out.
- A save that worked no longer shows as failed, and a failed change keeps its original time with Retry or Discard.
- The clock catches up after midnight and after sleep.
- Times far in the future or a clock set backwards are refused instead of changing the log.
- Page switches settle in about a quarter of a second, with less movement.
- Calendar opens with one draw and updates in place when mentions arrive.
- The spinning and bouncing tab icons are gone.
- Settings shows the Jibble connection as Local only; a disabled Jibble adapter is ready for later.

## 1.38.0: Time clock on Home, one-click Chaser, quieter titles

- Home has a time clock (clock in, breaks, clock out) with today's and this week's hours, saved only on this Mac.
- It never contacts Jibble: record your hours there yourself.
- Acknowledge, complete and new due dates in Chaser take one click, with no extra confirmation window.
- A double click can't send the same Chaser update twice, and a failed update stays on screen with Refresh.
- Page titles settle sooner and move less, so the content leads.
- Page changes do less work on click, which removes most of the occasional catch.
- Calendar also resizes on the window's own resize event.

## 1.37.0: New Home, My tasks and Calendar, brighter look, softer motion

- Home and My tasks show only Chaser tasks assigned to you, self-assigned ones included.
- Tasks kept on this Mac move to a separate file you can view, copy or show in Finder; nothing is deleted.
- New task opens Chaser or Slack.
- Home greets you, counts what's overdue and due today, and keeps a today task in view.
- In a wide window, Home adds a side column with Upcoming, the next service and recent media.
- Each task has one complete button; date choices moved into its ⋯ menu.
- My tasks is an aligned table with All, Overdue, Today and Upcoming, and search.
- Calendar shows your task deadlines next to church events, overdue ones included.
- Full-screen Calendar has square days with the chosen day's agenda beside them.
- Calendar's month arrows sit beside the month name, and the Today button is gone.
- Calendar remembers the 31st across shorter months.
- A private "For review" list is ready for dated Slack mentions, once Slack is connected.
- Titles settle letter by letter, and page changes are smoother.
- The link bar grows slightly on hover, and menus and titles no longer get selected by accident.
- New charcoal and mint look, with a live preview and brightness and saturation settings.
- The Motion and Speed settings are gone; Reduce motion stays.
- Fixed: one damaged task could blank the task list.
- Fixed: a pending acknowledgement showed twice on Home.
- Fixed: raw Slack channel IDs showed as the source.

## 1.36.0: Swaying navigation, moving letters, full Upcoming titles

- Today and the bottom buttons now hand off in one motion: up on the way out, down on the way back.
- Moving between bottom buttons sways sideways in button order instead of launching again.
- Big titles arrive letter by letter, last letter first, and leave in reverse.
- Home's Upcoming shows every task on the next date in full, wrapped, instead of a cut-off line.
- Clicking Upcoming opens every future task in My tasks, earliest first, with old filters cleared.
- My tasks shows long titles in full.
- GitHub now compiles the Mac app and runs its tests on every push.

## 1.35.0: To acknowledge, livelier navigation, update check on open

- Home: a “To acknowledge” section shows the newest Chaser assignment you haven’t acknowledged, with Acknowledge right there, even when it’s due later or has no date.
- View all opens My tasks with every assignment still waiting for acknowledgment.
- Newer assignments come first by when Media Tools first saw them, so a refresh never moves old ones to the top.
- Chaser refreshes when you come back to the app after a couple of minutes, and backs off after failures.
- Navigation moves again: top tabs sweep sideways, the bottom buttons rise into their view, and moving between them sends a low wave across.
- Reduce Motion keeps all of it instant.
- Media Tools checks for updates as soon as it opens and marks Settings when one is ready. It never installs on its own.

## 1.34.3: Long Chaser tasks no longer hide Home

- A Chaser task with a long multi-line title no longer pushes the rest of Home off screen (the cause of the blank Home).

## 1.34.2: Chaser startup and tab motion

- Home and My tasks distinguish a pending Chaser read from a confirmed empty list and show connection errors with a recovery action.
- Restore encrypted task snapshots after Keychain access. Cached rows remain read-only until verified. A task action can interrupt a periodic refresh without waiting for the network.
- Skip redundant Home draws and hidden row measurements. Shorten the stagger and soften movement across tabs.

## 1.34.1: Home never blank, smoother refreshes

- Home and My tasks never stay blank: if a view can’t be drawn, it says so, shows the error and offers Try again.
- A Chaser refresh with no task changes no longer redraws the whole list, so focus and scroll stay put.
- Home keeps its underline in the top bar.
- Chaser tasks line up with your other tasks.
- Page and tab motion is a little quicker.

## 1.34.0: Chaser actions on each task

- Acknowledge, Complete, reschedule (Today, Tomorrow, Friday, Pick date) and Open in Slack right on each Chaser task.
- Easier-to-read task rows; the Captions recording controls fit narrow windows.

## 1.33.0: Open at Login fixed, cleaner Home and My tasks

- Open at Login works: its script wasn’t being served, so the switch never turned on. It now uses a login agent that survives updates.
- Home: one “View all” link instead of two; Chaser only appears there when something is wrong.
- My tasks: Chaser’s refresh, links and disconnect are in one Chaser menu; the calendar line and footnote are gone.
- Escape in the task search clears it instead of leaving My tasks.
- Chaser keeps refreshing after one failed try, and a refresh no longer moves focus or the layout.
- A click no longer gets lost when tasks refresh while a detail is open.
- Projects lists synced projects too; Group by status has a sensible order.
- Two downloads at once both stay in the job bar; Cancel works while a link is still loading.
- A Premiere captions job no longer switches pages under you.
- The server survives damaged planner files and odd tool output, and stops if the app crashes.
- Old update downloads are cleaned up; a failed version check no longer offers an update.

## 1.32.1: Chaser connection and task status

- Connect with a personal API key. Media Tools can infer your Slack member ID from an individual assignment. Connection errors now distinguish network, key, account and response problems.
- Open a task’s status menu to acknowledge or complete it. My tasks adds status filters, grouping by status or channel, and a collapsible Action needed section.
- Open the Chaser dashboard or API keys directly from My tasks.

## 1.32.0: Personal Chaser assignments

- Choose Connect Chaser on Home or in My tasks. Enter your personal API key and Slack member ID. The app saves the key in Mac Keychain after a successful read.
- Home shows overdue and due-today assignments. My tasks includes future and undated assignments. Calendar stays separate.
- Acknowledge or complete your own assignment after confirmation. Open the Slack link for approvals.

## 1.31.0: Focused Home, calendar connection and Open at Login

- Home shows one list of overdue and due-today work in every window size; full screen no longer adds columns or a mini calendar.
- A quiet Upcoming line shows the next dates with work ("Tue 15 · 2"); a click shows that day in My tasks.
- Church calendar deadlines appear only in Calendar, not on Home, in My tasks, search or Projects.
- Connecting the church calendar is one flow from Calendar or My tasks: it asks for access once, picks the Google calendar when it can tell, and otherwise asks you to choose.
- Try again, Cancel, Disconnect and coming back from System Settings all finish with a clear message.
- New Settings switch: Open at Login.
- The Video link field no longer shows a blinking caret until you click or tab into it; Cmd+V on Download still pastes a link.
- A failed update's reason survives an offline check, Cancel refuses finished jobs, and a damaged History never breaks the window.

## 1.30.1: Smoother Home and a round of fixes

- The dock's dot follows your motion speed and no longer slides in from the edge. Pressing an icon gives feedback, and labels stay sharp on hover.
- Switching Home views slides only the content: the header buttons and "Coming up" stay put.
- A task's due date saves only with Save date, so typing it can't save a half-finished date.
- Opening a second task from a day list replaces the first, and focus stays in place after completing, starring or switching projects.
- A failed app update keeps saying why. The last recording you pick in Captions wins, and double-clicks no longer show false errors.
- Load again during a download shows the download. Cancel and damaged History files no longer give confusing errors.

## 1.30.0: Month calendar and clearer task controls

- Calendar opens to the month, Sunday first, with names inside the dates. "+N more" opens the whole day.
- View the week, from Home or Calendar, and Back to month keep the date you were on.
- One calendar toolbar: back, Today, next, View the week, and + for a task or service on the selected day.
- Church calendar details, Read again, Change calendar and Disconnect share one menu. A failed read keeps the last deadlines, marked not current.
- All tasks is now My tasks, with search, a Filter menu, grouping and Reset.
- Click any task for its details. Synced deadlines say where to change them, with Copy link, Open in Slack and a star saved on this Mac.
- Home counts each group and links to today's tasks when overdue work fills the list.
- The dock's dot slides between destinations, and page motion is shorter.
- "‹ All projects" goes back again.

## 1.29.0: Today and weekly deadlines

- Home shows overdue tasks first, followed by work due today. All tasks still includes future and undated work.
- Calendar opens to the week. Use the arrows to browse or switch to Month.
- Connect a church calendar already synced to macOS to read tagged VF deadlines from the past two years through the next year. Open a deadline to update it in Slack. The app does not write to calendars.
- Removed the curved line and underline beneath Home.

## 1.28.2: Easier returns to Home and more compact controls

- Click the selected bottom button again or use the up arrow above it to go Home. The dock stays anchored while you switch views. The house is larger and sits over a curved toolbar edge.
- Settings gives Appearance its own column. Palette, Fine-tune colours and Motion fit without an inner scroll bar. Downloading uses only the space it needs.
- Recent downloads appear in groups of four with a title and details on each row. History search no longer highlights text on Download.

## 1.28.1: Appearance stays the same size

- Palette opens by default. Choose Fine-tune colours or Motion to switch sections without moving the rest of Settings. Longer sections scroll inside the panel.

## 1.28.0: Smoother tabs and more control over appearance

- The tab highlight stretches as it travels and follows quick changes of direction. Headings stay intact as they slide into place.
- Settings → Appearance has Original, Graphite, Midnight and Frost palettes. Custom remembers your own colours. Fine-tune the accent with a colour picker or hex code, adjust contrast, tint, glow and tab fill, or reset the look.
- Motion controls adjust speed, stretch, slide distance, hover zoom and parallax. Reduce Motion also follows your Mac.
- Full-screen Home keeps the calendar, services and projects in view with an empty task list. Project and date shortcuts open directly, and narrow windows use fewer columns.
- History keeps your scroll position during refresh and ignores old replies.

## 1.27.2: Folder button asks which folder

- Home's folder button is a folder with an arrow just above its corner, set apart by a small gap.
- Clicking it asks which folder to open, starting in the download folder, then opens it in Finder.

## 1.27.1: Clearer highlights

- While a download or caption job runs, its tab icon in the top bar pulses in the accent colour.
- When a download finishes, Show in Finder is the solid button for 10 seconds.
- Once a recording is chosen in Captions, its name is bold and the drop area gets an accent edge.
- History search underlines the matching words.
- On Home, tasks due today show in the accent colour (overdue stays coral).
- In Settings, Reset only shows when a slider isn't at its default.

## 1.27.0: Colour sliders, update dot, scrolling History, full-screen Home

- Accent colour and grey tone are now hue sliders. "Grey lightness" is now "Lightness".
- The Settings gear gets a dot when an app update is waiting. The app checks on its own every 6 hours.
- The download engine is folded into one row in Settings, because it updates itself weekly. It opens on its own
  if something goes wrong.
- Update notes are shorter.
- History is one panel that scrolls inside the window, with a visible scroll bar and "1–9 of 40".
- Home: the folder button is an open folder with an arrow. Only the icon you hover floats.
- Home in full screen shows My work, Projects, Services and Calendar together.
- Captions buttons are restyled to match the app.

## 1.26.2: Smoother page changes, and Home's row only grows on hover

- **No more preview on hover.** Hovering All tasks, Projects, Services or Calendar on Home just makes them grow a
  little, as before; the large preview that dimmed your list is gone. Click to open, as always.
- **Every page animates in, Home included.** Home's task rows, group labels and side notes now cascade in one after
  another like the other pages, instead of only the heading moving (the list was redrawn just after its animation
  started, which cut it off). The extra whole-page zoom on top of it is gone. Switching between My work, All tasks,
  Projects, Services and Calendar slides the same way, from the side each sits on in the row below; the row itself
  stays still.
- **Headings slide in from a fixed point.** The letters of each page's title now always close up toward the first
  letter, beside the page's icon, whichever way you move. Before, going one direction pinned the last letter
  instead, so the word slid back over the icon. Home's "My work" does it too now.
- **Fixed: a scroll bar flashed at the bottom going from Captions to Home,** while the page slid in from the right.

## 1.26.1: No more freezing when you leave Home

- **Fixed: Media Tools froze (and needed Force Quit) when you left Home for History or any other page.** In 1.26.0,
  Home cleared its hover preview whenever it was hidden, and that clearing counted as a new change, so it ran again,
  forever, and the window stopped drawing. Home now clears its preview once, as you leave.
- **One highlight at a time in the top bar.** The moving pill belongs to Download, Home and Captions only. History
  and Settings no longer pull it across the bar; the open one just shows brighter text and a coloured icon, with no
  glow. Going between History and Settings doesn't flash the pill. Hovering either no longer turns it the accent
  colour, so it can't look selected.

## 1.26.0: Floating workspace navigation and monthly calendar

- Home keeps My work in due-date order. All tasks, Projects, Services and Calendar sit in a floating row below the work. The profile and download folder are beside the create action.
- Pause over a destination to preview it. Move away to cancel, click to open, or use the arrow keys and Return. Escape returns to My work. Reduce Motion turns off the movement.
- Calendar now shows open dated tasks and scheduled services together. Pick a day to view its agenda, edit an item or add work on that date.
- Home measures the available space after accounting for the bottom row and the Coming up column, including when an inactive window first loads.

## 1.25.0: Home is My work, one list in due-date order

- **Home opens on My work:** one list of your open tasks, overdue first, then today, then upcoming (soonest first), then
  tasks with no date. The first task is the strongest thing on the screen; overdue says so in words and in red. Tick
  a task off and the next one moves up, with the keyboard on it. Done tasks leave Home and stay in All tasks, where
  you can reopen them.
- **Due dates:** New task and Edit have an optional due date (No date clears it). A date is a calendar day: it doesn't
  move a day in other time zones, and today's tasks count as overdue tomorrow.
- **Fits the window:** as many tasks as fit show, whole, with **View all N open tasks** below when there are more.
  Bigger windows show more tasks, not taller boxes. It adjusts when the window is resized, goes full screen, or a
  download's progress bar appears. New task and View all always stay on screen.
- **Calmer layout:** a slim list on the left (All tasks, Projects, Services, Calendar, Open download folder, your
  name) instead of boxed panels. In smaller windows it folds into a **Workspace** menu. Beside the list, when there
  is something to show: the next service with its checklist progress, and **Coming up**, the dated tasks after the
  ones shown, by day. The Quick actions panel and the big project tiles are gone; Projects lists projects with how
  many tasks are done.
- **Empty and finished:** no tasks shows one invitation to add the first; everything done shows a short All done.
- Tasks now have their own ID, so editing or ticking always changes the task you see. Older planners are upgraded
  when the app opens, keeping every task, project and service.
- **Chaser and Slack aren't connected yet.** Home shows only tasks kept on this Mac, and never a pretend connection.
  The app has a place ready to bring in work assigned to you once Chaser can be signed into from Media Tools.

## 1.24.2: One theme and wider layouts across Media Tools

- Home now follows Settings → Appearance, including accent colour, grey tone and lightness. The centre tab uses a house icon with a Home tooltip.
- The dashboard uses the same fonts, controls and panels as the tools. Project tiles show folders and progress, and empty panels explain how to add work.
- Wider windows use more space for the preview, history, service checklists and dashboard. Captions and Settings use side-by-side sections when there is room.

## 1.24.1: Home in the middle of the top bar

- Use Home between Download and Captions to return to the dashboard from any screen. The VF Media logo still works too.
- History is now beside Settings.

## 1.24.0: VF Media home dashboard

- Media Tools opens on Home. Click the VF Media logo to return from Download, Captions, History or Settings.
- Add tasks, group them by project and check off preparation steps for upcoming services. Calendar lists services in local time.
- Use Set name to personalize the greeting. The planner stays on this Mac in dashboard.json alongside the existing app settings. It does not sync with Chaser.
- Download and caption jobs still use the existing tools. Quick actions open those tools or the current output folder.

## 1.23.8: Updates only for app changes; the Premiere panel releases on its own

- **Media Downloader offers an update only when its release number goes up.** Before, any new commit on GitHub
  counted: every Premiere panel release, and even a test report, showed "An update is available" and rebuilt
  the app. Now a build with a number compares numbers. Builds from before numbering still compare commits.
- **The Premiere panel has its own release notes,** in `Premiere Importer/CHANGELOG.md`, from 2.5.7 on. A
  panel-only release no longer raises Media Tools' number, so the app stays put. Update the panel from its own
  Update button.
- This release itself is an app change (the update check), so the app offers it once. This build is the one
  that stops the extra updates.
- Comes with Import Styled Captions 2.5.7; see `Premiere Importer/CHANGELOG.md`.

## 1.23.7: Premiere panel: lighter on Premiere, graphics that never show inserted again, a final name check (panel 2.5.6)

**Import Styled Captions 2.5.6** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.6%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.6.ccx))

From `docs/claude-prompts/2026-12-09-native-2.5.5-lock-fixed-white-crash-recovery.md`. Seen in Premiere 27.0.0
build 88:

- The lock fix held. **Gold placed 21/21** with exact ticks, but one saved name (cue 13) was gone, though it
  had read back fine. **White reached 72/72** with exact ticks only through Resume on a recovery project.
- Single White runs stopped at cues 29, 40 and 46: Premiere handed a graphic back that never reached V3.
  Premiere crashed twice in its scripting engine (V8: `napi_delete_reference`,
  `Promise::Resolver::Resolve`).
- Reopening a recovered project offered "the remaining 27" though 65 were there. Add itself counted right.

What changed:

- **Far fewer calls into Premiere per caption.** Finding a new graphic used to read start, end and name of
  every clip on the track, every 250 ms: about 3 × 72 calls per look by the end of a White run. Now it reads
  only the track's clip count until that changes, then one start per clip, then the one match in full. No
  Premiere handles are kept between looks. This may be what the scripting engine choked on, but it isn't
  proven.
- **A graphic that never shows is given 10 s, then inserted once more.** That only happens if the track is
  exactly as it was. If both turn up, nothing is touched. The report notes it.
- **A final check:** after the last caption, every caption of the import is checked against its record. A name
  Premiere undid is given back (same rule as 2.5.4), and anything else is named in the message and report.
- **Saved as it goes:** the report is saved before each caption, so after a crash it says which caption was
  being added. It now has step-by-step timings (insert, seen, text, length, name) for the last 40 captions, to
  decide whether pacing would help.
- **The resume count is checked against the timeline** as soon as a file and timeline are chosen.
- No pacing added yet: the timings from the next Mac run should show whether Premiere slows down before it
  stalls.
- Tests: panel 80/80 (a graphic that never shows, then does on the next insert; one that never does; a name
  undone after its check; the report saved mid-run; the resume count). Core 49/49. Not yet run in Premiere.

## 1.23.6: Premiere panel: fix 2.5.4 stopping on every first caption (panel 2.5.5)

**Import Styled Captions 2.5.5** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.5%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.5.ccx))

From `docs/claude-prompts/2026-12-09-native-2.5.4-locked-access-regression.md`. Seen in Premiere 27.0.0 build 88:
2.5.4 stopped White at 0 of 72 and Gold at 0 of 21. Each first graphic was placed and recognized, then the
length step failed with "Requires locked access (while making the length change)". The half-made graphic was
taken out both times.

- **Cause:** to report which step failed, 2.5.4 made the length and name changes before entering Premiere's
  locked access. Premiere 27 makes them only inside it. They are made inside the transaction, inside the lock,
  again, as in 2.5.3. The report still says whether making, adding or running the change failed, without
  waiting on anything inside the lock.
- **Why the tests missed it:** the pretend Premiere didn't enforce the lock. Now it refuses to make any change,
  insert or removal outside locked access, as Premiere does. Run against 2.5.4's code it fails 28 tests with the
  Mac's exact error.
- New tests: a whole import and a removal make nothing outside the lock; a change that fails as it's made is
  reported as such. Panel 77/77, core 49/49. Not yet run in Premiere. The 2.5.4 name ledger and repair are
  unchanged and still untried on the Mac.

## 1.23.5: Premiere panel: captions whose names Premiere undoes are caught and given back (panel 2.5.4)

**Import Styled Captions 2.5.4** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.4%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.4.ccx))

From `docs/claude-prompts/2026-12-09-native-2.5.3-gold-passes-white-resume-fails.md` (Premiere 27.0.0 build 88,
1080 × 1350 at 59.94, Run 002). Seen in Premiere:

- The first graphic was recognized for both styles. **Gold passed 21 of 21**, and every saved range matched
  the plan.
- **White stopped at caption 9 of 72.** The length change threw "A nullptr was dereferenced", and afterwards
  caption 9's graphic was gone. In the saved project, caption 5 was still at frames 83–103 but carried
  Premiere's own 7-character name instead of the panel's, so Add the remaining stopped on it as a clip that
  wasn't one of these captions. Why Premiere's error reached back to caption 5 is still unknown.

What changed:

- **Every placed caption is recorded:** its exact start and end ticks, and the name Premiere gave it before
  the panel renamed it. This survives closing the panel (the last 10 imports).
- **After any failure,** each caption placed before it is checked against that record. Copy details names
  every one that lost its name, left the track, or shares its place with another clip, and the error says
  captions before it changed.
- **Add again gives a lost name back,** only when the caption can be identified for certain: one clip at
  exactly the recorded ticks, still carrying the name Premiere gave it. Anything else (renamed by the editor,
  moved, two clips) is never renamed or removed, and Add stops and names its timecode. Nothing is deleted on
  place or name alone.
- Errors in the length or name step now say whether making the change or Premiere running it failed.
- Tests: panel 75/75, including a mock of the Mac run (caption 9's error undoes caption 5's name and removes
  caption 9; Add then finishes 72 captions with each name exactly once) and an editor-renamed caption that is
  left alone. Core 49/49. Not yet run in Premiere.

## 1.23.4: Premiere panel: graphics Premiere names itself are recognised (panel 2.5.3)

**Import Styled Captions 2.5.3** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.3%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.3.ccx))

From `docs/claude-prompts/2026-12-09-native-2.5.2-first-graphic-not-recognized.md` (Premiere 27.0.0 build 88,
UXP, 1080 × 1350 at 59.94). Seen in Premiere: Transcribe timeline audio from 0 matched Run 002 exactly. Then
both White (0/72) and Gold (0/21) stopped on the first graphic. V3 went from 0 clips to 1, on the caption's
frame, with nothing else changed, yet the panel said no graphic of this caption was there.

- **Cause:** 2.5.2 only accepted a new graphic that was unnamed or already had the caption's name. Premiere names
  a new MOGRT clip itself, so the one real graphic was always turned down. The test mock made unnamed clips,
  so the tests passed.
- **Fix:** the caption's graphic is now the one clip on its track that starts on its frame, whatever Premiere
  called it. If any clip already started on that frame before the insert, nothing is renamed, trimmed or removed.
  If two clips start there, nothing is touched. The clip is still looked up afresh before every change, and
  Premiere's handle is still never used.
- **Report:** the first caption's `track` line now gives the graphic's frames, start ticks against the ticks asked
  for, and what kind of name Premiere gave it (empty, the template file's, the caption's, or another, with its
  length only). A new clip that lands on the wrong frame is reported as that, with its frames and ticks, and is
  left alone. Before, that case looked like "no graphic".
- **Leftover ledger** keeps the name Premiere gave a graphic it couldn't take out, so Add removes that clip and
  no other. An editor's clip on that frame with any other name still stops Add.
- **Tests:** the mock now names new graphics the way Premiere does (`insertName`, with `insertShift` for the
  wrong frame). New tests cover a Premiere-named graphic (template-file name, another name, empty), a long file
  with every graphic named and late, the wrong frame, and two named candidates. Panel 73/73, core 49/49.

Not yet run in Premiere.

## 1.23.3: One-command tests and releases, and a CLAUDE.md

Tooling only: the apps and the Premiere panel (still 2.5.2) are unchanged.

- `python scripts/run_tests.py` runs the Premiere panel and core tests in headless Edge or Chrome and prints
  one line per set (about 10 s, down from about 80 s in a visible browser tab). Failures show the test name and
  reason. `all` adds Media Downloader's Python tests.
- `python scripts/release.py X.Y.Z [--panel A.B.C] --body notes.txt` does a whole release. It checks the
  CHANGELOG heading and runs the tests. It sets VERSION, and with --panel it bumps the panel's three version
  numbers and the doc's download links, builds, swaps the release packages and updates this computer's CEP
  copy. Then it checks line endings, commits and pushes.
- `CLAUDE.md` holds the project's rules (Mac only, LF endings, a release on every push, no After Effects, the
  shell gotcha), the commands and the layout, so each session starts with them.
- `.claude/skills/mac-report` (`/mac-report`) is the loop for new reports in `docs/claude-prompts/`: find
  what's new, trace each failure to the code, add a mock test, fix, release, and update ChatGPT's Mac
  checklist.
- `test_outputs.py` skips itself when the app's own FFmpeg isn't installed (it's set up on the Mac), so the
  Python tests pass on this PC: 155 run, 6 skipped.

## 1.23.2: Premiere panel: every graphic found and checked on the timeline (Run 002 report)

**Import Styled Captions 2.5.2** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.2%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.2.ccx))

From `docs/claude-prompts/2026-12-09-run-002-partial-graphics-and-timeline-audio.md` (Premiere 27.0.0 build 88, UXP):

- **The graphic is always the one on the timeline.** Each caption's graphic is now found on its track (its frame,
  unnamed or already carrying its name, and not there before the insert), and Premiere's handed-back handle is
  never used for changes. This applies to every caption, not just the first. After a refusal ("A nullptr was
  dereferenced", seen on caption 8 of 21 and 9 of 72) it is found afresh before the next try. Premiere gets up to
  3 s to show a new graphic.
- **Length and name are separate steps** (`length`, `name` in Copy details). After a refusal, the panel first
  checks whether the change went through anyway, and does it again only if it didn't.
- **Fixed: clean-up expected a count of −1** when Premiere handed back a graphic that never appeared on V3. Now
  the report says exactly that (and whether other tracks changed), and nothing is removed. Clean-up only ever
  removes the graphic it found for this caption. If more than one graphic could be it, nothing is removed.
- **Leftovers are noted, not guessed.** A graphic a failed try couldn't take out is noted, and Add takes it out
  first next time. Any other clip where a caption goes is left alone: Add stops and names its timecode.
  (2.5.1 removed any unnamed clip there.)
- **Add the remaining … survives closing the panel** (the button's tooltip says how many are placed). The
  timeline is still checked for what's already there before carrying on.
- **Transcribe timeline audio writes a report**, sent with Send to GitHub. It covers the range and where it came
  from, the export, each state Media Downloader reported, and the captions file (type, size, cues, words, first
  and last times). It also records the placement and the stage that failed. It has no names, paths or words.
  **Load the last transcription** picks up the last audio sent if the panel closed or missed the answer. On
  anything but a Mac it says it needs Media Downloader on a Mac before exporting.
- Tests: panel 69/69 (stale handle, late graphic, vanished graphic, a name that went through anyway, an unrelated
  clip, leftover, resume after reopening, transcription report and reload); core 49/49 (72 tightly timed words
  at 59.94 fps, in order, at 1 and 4 words). Mocks only: not yet run in Premiere.

## 1.23.1: Premiere panel: fixes from the first Send to GitHub report

**Import Styled Captions 2.5.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.1%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.1.ccx))

From `docs/claude-prompts/2026-12-09-18-44-55-premiere-panel-logs.md` (Premiere 27.0.0, UXP):

- **Fixed: Add again stopped at caption 10 of 21.** The earlier, failed try had left a half-made graphic where
  caption 10 goes. The new graphic landed on top of it and replaced it, so the track's clip count didn't go up
  and the panel stopped. Now, before adding onto an earlier import's track, the panel takes out any unnamed
  graphic sitting exactly where a caption still to add starts. Copy details notes it.
- **Fixed: Insert test graphics failed with "Invalid parameter" for both styles.** They were going onto V4,
  which didn't exist. Premiere 27's UXP insert doesn't make a new track, and its API has no way to add one. When
  every track above your clips is in use, the UXP plugin now stops before inserting anything and asks for an
  empty video track (Sequence › Add Tracks…). The CEP panel still adds a track itself.
- Clean-up after a failure now gives Premiere up to 1.5 s to report the new clip count (the "It is still on the
  timeline" seen in every Mac report), and says the count it saw.
- Panel tests 61 of 61. Not yet run on the Mac.

## 1.23.0: Transcribe timeline audio: Premiere → Media Downloader → captions → Premiere

**Import Styled Captions 2.5.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.0%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.5.0.ccx))

- **Transcribe timeline audio**, a new button at the top of the panel's Captions tab:
  1. The panel exports the timeline's audio as a WAV (with its own preset, `presets/wav-48k.epr`). The part to
     transcribe is the selected clips' span, else In to Out, else the whole timeline.
  2. It hands the audio to Media Downloader through `~/Library/Application Support/Victory Faith Media
     Downloader/Premiere Handoff/`.
  3. Media Downloader (it must be open) picks it up by itself, cuts that part, transcribes it with Whisper like
     Transcribe on this Mac, and saves the run in the library under the timeline's name. Its Captions tab follows
     the job.
  4. The panel shows the progress, loads the captions when they're done, and sets Start at to **Where the audio
     is**. Click Add to place them.
- The UXP plugin now asks for full disk access (`localFileSystem: fullAccess`) to reach the handoff folder.
- Media Downloader: a handoff watcher (`server.py`), and `test_premiere_handoff.py` (8 tests).
- Checked here: panel tests 59 of 59 (including the round trip with a pretend Media Downloader), Media Downloader
  tests. The real export, selection reading and transcription are unchecked on the Mac; see
  `docs/claude-prompts/2026-12-09-mac-check-2.5.0.md`.

## 1.22.0: Premiere panel: exact Whisper timing, any Whisper JSON, new look, Send to GitHub

**Import Styled Captions 2.4.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.4.0%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.4.0.ccx))

- **Caption timing follows the Whisper word times.**
  - A caption now appears on the frame its first word is spoken. Before, every caption came half a second
    early (the reading lead meant for the SRT).
  - A caption leaves half a second after its last word when there's a pause, instead of hanging until the next
    caption.
- **Reads any Whisper JSON, not just the Media Tools files:**
  - Whisper's own `transcript.json` (openai-whisper, faster-whisper, stable-ts), WhisperX, Hugging Face chunks
    and whisper.cpp. WebVTT captions too.
  - Pieces of one word and stray punctuation are joined to their word.
  - A word with no time gets one from its neighbours. Small timing slips are mended instead of refusing the file.
- **White (one word) always splits**, even a file with only whole-caption timing, so every caption is one word.
- **White first-graphic check:** the panel now gives Premiere up to 1.5 s to finish placing the graphic before
  calling it misplaced. If it still fails, the report lists every video track's clip count and what Premiere
  handed back.
- **New look**, after The Anime Scripter: Captions and Troubleshooting tabs, cards, Spectrum blue, Adobe's font.
- **Send to GitHub** (Troubleshooting): opens a new file in `docs/claude-prompts` on GitHub with the last import
  and test reports filled in, names already taken out. It's saved when you click Commit changes there.
- Checked in the browser: panel tests 57 of 57 and core tests, including the Whisper formats. Not yet run on the Mac.

## 1.21.1: Fixes for missing captions and the White style in the Premiere panel

**Import Styled Captions 2.3.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.3.1%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.3.1.ccx))

From the Mac run of 2.3.0 (`docs/claude-prompts/2026-12-09-premiere-2.3.0-caption-error-logs.md`).

- **Fixed: the White style didn't work at all.** Every White caption's template copy was damaged when its words
  were written in. Four bytes just before the words only looked like a pointer to them, and they were changed too.
  Now only the real pointer and the size change.
- **Fixed: Gold captions going missing part way** (stopped at caption 9 or 14 of 21 on a 59.94 fps timeline, with
  "A nullptr was dereferenced").
  - Premiere sometimes hands back a graphic it hasn't finished making.
  - The plugin now looks the graphic up again on the timeline and tries up to 4 times, with a short wait between.
  - A retry is noted in Copy details.
- When the first graphic lands in the wrong place, the message now says how many clips the track has and how many
  items Premiere handed back, and the clean-up checks the count afterwards.
- Checked in the browser: panel tests 56 of 56, including a nullptr on caption 9 being retried with every caption
  added, and the White copy changing only the size and one pointer. Not yet run again on the Mac.

## 1.21.0: The Premiere panel puts the captions on as real text graphics

**Import Styled Captions 2.3.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.3.0%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.3.0.ccx))

- **New: one styled, editable text graphic per caption, in one Add.** This was the plan from the start (issue #3):
  the words in the editor's own Gold or White style, each timed to the speech, on its own video track.
  - Until now a script couldn't write the words into the two styles, because they were made in Premiere.
  - The panel now writes a copy of the style's template for each caption, with that caption's words already in it,
    and places the copies one by one.
  - Each caption is an ordinary Premiere text graphic: retype it with the Type tool. Font, size and box are the
    editor's own.
- **Graphics is now the default** in both the CEP panel and the UXP plugin. Captions track (CEP) and SRT file (UXP)
  are still there as the second choice. Settings saved by an older version start on Graphics once.
- **The styles need Premiere 27.** On Premiere 26 or earlier the panel says so before adding anything and points to
  Captions track or SRT.
- **Text colour is hidden.** Premiere-made text has no colour control a script can reach, so the captions keep the
  style's own colour.
- The Captions screen's note for Premiere now says Add makes the graphics.
- Checked:
  - in real Premiere 26 on Windows, through the panel: 3 captions came out with their own words, times and names,
    with a template made in 26 standing in for the styles;
  - in the browser: core tests 42 of 42, panel tests 54 of 54.
- Still to check on the Mac with Premiere 27: the two real styles
  (`docs/claude-prompts/2026-12-09-mac-check-2.3.0.md`).

## 1.20.0: Fixes from the Mac test of the Premiere panel

**Import Styled Captions 2.2.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.2.1%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.2.1.ccx))

Fixes what ChatGPT found testing 2.2.0 on macOS 27.2.1 with Premiere 27.0.0 (`docs/claude-prompts/2026-12-09-mac-*.md`).

- **Fixed: after upgrading, the plugin still opened on Graphics**, the route that fails.
  - Older saved settings now start on the route that works: SRT in the UXP plugin, Captions track in the CEP panel.
  - Style, words, timing and placement are kept.
- **Fixed: rows that should be hidden showed in the UXP plugin on the Mac**, such as Text colour and the empty Change card.
- **Fixed: the UXP plugin's SRT had no byte-order mark.** It's now written as UTF-8 bytes, starting EF BB BF.
- **Fixed: Mac paths that differed only in case were taken for the same file.**
- **Changed: the second Add is a clear choice.**
  - The panel says the SRT is already in the project and that it can't check the timeline.
  - The button becomes **Add again anyway**.
  - Changing anything clears it.
- **Docs:** the 2.1.2 and 2.2.0 Windows checks are labelled with their versions, and the package descriptions match what really happens.

### What was checked, and where

**Mock tests** (browser): `core.test.html` 42 of 42 and `panel.test.html` 59 of 59.

**Real Premiere:** not run for 2.2.1. The Mac checks still open are listed in the guide.

## 1.19.1: A checklist for testing the Premiere panel on the Mac

- Added [`docs/claude-prompts/2026-12-09-mac-checks-request.md`](docs/claude-prompts/2026-12-09-mac-checks-request.md), for the Mac reviewer. It asks for:
  - a code review of 2.2.0;
  - Premiere 27 checks of the CEP captions-track route and the UXP SRT route;
  - the exact by-hand steps for Track Style and Upgrade caption to graphic;
  - whether Premiere 27 overwrites captions onto an existing Subtitle track;
  - byte dumps of the saved SRTs.
- No change to the app or the plugin. Import Styled Captions is still 2.2.0.

## 1.19.0: The UXP plugin saves an SRT; the CEP captions track retries safely

**Import Styled Captions 2.2.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.2.0%20(CEP).zip), [CCX](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.2.0.ccx))

Fixes what the December 9 review found (`docs/claude-prompts/`).

- **The UXP plugin (.ccx) now saves an SRT by default.**
  - Its graphics route can't write the words of the shipped templates, so it always stopped at the first caption.
  - **Add as › SRT file to import** saves the captions, grouped and timed as set, and says how to import them and where to drop them.
  - With Start at Playhead, the panel says to drop the SRT at the start, so the playhead offset isn't applied twice.
  - Graphics is still there as the second choice, with a note that it stops at the first caption.
- **CEP panel: the captions track retries safely.**
  - The SRT's project item is matched by its file, not its name.
  - A refused captions track is made on the next Add, from the SRT already imported.
  - Captions added before get a plain explanation, and the next Add puts them on again without a second import.
  - It no longer asks you to delete a project item.
- **CEP panel: the open timeline is checked again** right before the captions go on. If you switched timelines, it stops.
- **Warning added:** when the timeline already has a Subtitle captions track, Premiere puts the captions on that track and replaces captions at the same times. Edit › Undo brings them back.
- **Media Tools:** the finished Captions screen names the panel's menu, Window › Extensions › Import Styled Captions.

### What was checked, and where

**Mock tests** (browser): `core.test.html` 42 of 42 and `panel.test.html` 55 of 55.

**Real Premiere 26.2.2 on Windows:**

- with **2.1.2**: the editor added captions with the panel's buttons, and the SRT went to Desktop › Styled Captions;
- with **2.2.0**, called directly through the debug port, not through the buttons: the new host step made the captions, found them again by their file, rebuilt from the same item, and refused a wrong timeline;
- Premiere's History showed that it overwrites onto an existing Subtitle track.

**Not checked:** the UXP SRT route in real Premiere, and anything on the Mac.

## 1.18.2: The captions SRT is saved on the Desktop

**Import Styled Captions 2.1.2** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.1.2%20(CEP).zip))

- **The captions SRT now goes in a Styled Captions folder on the Desktop**, where it is easy to find. Before, it went next to the Premiere project, often deep in Documents. If there is no Desktop folder, it goes in Documents.
- The done message names the folder it was saved in.

### What was checked, and where

**Mock tests** (browser, not Premiere): `panel.test.html` 52 of 52, including the Desktop folder and the Documents fallback.

**Real Premiere:** not run for this change.

## 1.18.1: The Premiere captions track works in real Premiere

**Import Styled Captions 2.1.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.1.1%20(CEP).zip))

- **Fixed: Add as Captions track stopped with "Premiere didn't import the captions file".**
  - Premiere reads the panel's script file as Latin-1, which mangled the SRT's byte-order mark into six wrong bytes.
  - Premiere then refused the file with "header error".
  - The script file is now plain ASCII.
- **Fixed:** the panel's messages showed `didnâ€™t` instead of "didn't".
- A new test keeps the script file plain ASCII.

### What was checked, and where

**Mock tests** (browser, not Premiere): `core.test.html` 42 of 42 and `panel.test.html` 52 of 52.

**Real Premiere 26.2.2 on Windows**, with the fixed script:

- the 12-caption test SRT made a **Subtitle** captions track, and the first caption showed in the Program monitor;
- running it a second time added nothing and said so.

This run called the panel's captions-track step directly. It did not click the panel's buttons, because Premiere's file dialog couldn't be used from here.

## 1.18.0: The Premiere panel can make a captions track, with no After Effects

**Import Styled Captions 2.1.0** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.1.0%20(CEP).zip))

- **A new Add as row, Captions track by default.** In 1.17.1 real Premiere showed that scripts can't write the words of templates made in Premiere. This is a way round that:
  - the panel writes the captions as an SRT, on their exact frames, in a **Styled Captions** folder next to the project;
  - it imports the SRT and makes a Premiere captions track from it on the open timeline.
- **The style:** select the captions track and pick a saved **Track Style** in Properties, which styles every caption at once. Text colour is hidden in this mode, since it doesn't apply.
- **One graphic per caption** is still possible from there, by hand, with Premiere's **Upgrade caption to graphic**.
- Adding the same captions again adds nothing and says so: the SRT's name carries the import's code.
- **Graphics, one per caption**, the template route, is still there as the other choice. The UXP plugin can only make graphics, so it doesn't show the row.

### What was checked, and where

**Mock tests** (browser, not Premiere): `core.test.html` 42 of 42 and `panel.test.html` 51 of 51. The new checks cover:

- frame-exact SRT times at 25 and 29.97 fps;
- the file written next to the project, or in Documents when the project is unsaved;
- one captions track made, as subtitles, with no graphics placed;
- adding again adds nothing;
- a refused captions track ends in a plain failure;
- the UXP plugin showing no Add as row.

**Real Premiere:** **not run yet.** In Premiere 26.2.2 the panel showed the Add as row. The run stopped at Premiere's file dialog, which needs the owner's OK to use.

**Fully automatic?** Not claimed until a real run. As designed, it's one click for all the words and times. Picking a Track Style is by hand, and so is Upgrade caption to graphic for a graphic per caption.

## 1.17.1: The Premiere panel, tried in real Premiere

From the latest note on [issue #3](https://github.com/media954/church-media-tools/issues/3).

**Import Styled Captions 2.0.1** ([CEP zip](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.0.1%20(CEP).zip))

- **When it can't write the words, the panel says why.** A template made in Premiere becomes a plain text graphic once it's placed, and scripts can't write its words. The message now says that, instead of "no text control … (only … Text)".
- **It looks for the words in every part of the graphic,** not only the template component. Its report lists every control of every part, and the first few character codes of short values, so stored data can be told from text. In Premiere 26, reopening the panel didn't bring in the character codes; restarting Premiere probably will, but that hasn't been checked.
- **It loads its Premiere-side script every time the panel opens,** instead of skipping that when an older copy is already loaded.

### What was checked, and where

**Real Premiere** (Premiere Pro 26.2.2 on the Windows development PC, 8 Dec 2026):

- The Windows install script worked. The panel opened from Window › Extensions, read the timeline and found both templates.
- **The two real templates don't load in Premiere 26.** They were saved by Premiere 27, and `importMGT` stops with "Unknown exception [1]". They should load in 27 on the Mac, but that hasn't been checked.
- With a stand-in template made in 26, the panel placed the graphic on a new video track. Cleanup took it out again, and no other clip moved.
- **The words could not be set.**
  - The placed graphic has no template component, only Opacity, Motion, Vector Motion and Text.
  - Its Source Text comes back as stored binary data (font, size, words), not text the panel can write.
  - It has no colour control.
  - So every Add stops at the first caption, takes that graphic out, and leaves the timeline as it was.

**Mock tests** (browser, not Premiere): `panel.test.html` 49 of 49, `core.test.html` 41 of 41.

**Fully automatic?** **No.** With the current Gold and White templates, made in Premiere, no script can fill in the words. That needs templates made in After Effects, which is set aside for now.

## 1.17.0: A Premiere panel that fills in the captions, two new accent colours, and a soft glow

From the latest note on [issue #3](https://github.com/media954/church-media-tools/issues/3).

**Media Tools**

- **Two new accent colours: Sky Blue (#8BD4FF) and Soft Coral (#FF9C88).** **Accent colour** is now the first row of Settings › Appearance, with six named swatches: Blue, Sky Blue, Violet, Mint, Apricot, Soft Coral. Each one sets the highlight, its surface and hover tints, and is remembered like the others.
- **A soft glow on coloured parts.** One shared style: about 4 px, no spread, around 11% of the element's own colour, never pulsing (8% on text). It's on the active tab and toggle, switches that are on, the playhead, the main button, the chosen swatch, slider thumbs, the loader bar, and coloured icons and status text. It follows the accent.

**Import Styled Captions 2.0.0: the CEP panel**

- **It fills in the captions.** Premiere 27's plugin API (UXP) can't reach the text of templates made in Premiere, which is why 1.0.3–1.0.5 stopped at text. 2.0.0 adds the same panel as a **CEP panel** that runs in Premiere 2022 and later, including 2026 and 2027.
  - It places each caption with ExtendScript (`importMGT`) on its own new video track.
  - It writes the words into the template's `TextLayer` (`getMGTComponent`), keeping the template's font, size and look.
  - It sets each caption's length and name, and reads them back. Every caption stays its own editable graphic.
  - Everything else is the same panel: retries without doubles, Stop, the track checks, the reports.
- **Install:** download [`Import Styled Captions 2.0.0 (CEP).zip`](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%202.0.0%20(CEP).zip), unzip it, quit Premiere, and run `install-mac.command` (Mac) or `install-windows.ps1` (Windows).
  - The script copies the panel to your user's CEP extensions folder.
  - It also turns on Adobe's `PlayerDebugMode` for your user, which lets Premiere load a panel that isn't from Adobe's store.
  - Then open **Window › Extensions › Import Styled Captions**. Its update button opens the next zip in your browser.
- **Text colour,** directly under Style: Style default, Sky Blue or Soft Coral.
  - The sample, a colour dot and the white style's glow follow it.
  - It's remembered, and it's part of each import's code, so another colour goes on its own track.
  - The panel sets it through the template's colour control. **The two current templates have none**, so for now a colour other than Style default stops at the first caption with a plain message, and nothing comes out in the wrong colour.
  - Re-exporting each template with its text **Fill** ticked in Essential Graphics makes the colours work with no other change.
  - The UXP plugin can't set colours and says so before adding anything.
- The UXP `.ccx` is also 2.0.0 and still offered, but it can't fill in these templates.
- The panel's main and update buttons and its "done" box have the same soft glow.

### What was checked, and where

**Mock tests** (browser on the Windows development PC, not Premiere):

- `panel.test.html`: 49 of 49 pass. The new checks drive the real `host.jsx` through a pretend ExtendScript Premiere. They cover:
  - one cue, a full file, and adding again;
  - a colour through a Fill Color control;
  - a template with no colour control;
  - test graphics;
  - the CEP update;
  - the colour menu, and the UXP plugin refusing a colour.
- `core.test.html`: 41 of 41 pass, adding the colours.
- Media Tools' Python tests: 141. The only failure is the usual one, FFmpeg not being on this PC. A new test checks that every swatch is an allowed accent with its colours, and that Accent colour comes first.

**Real Premiere:** none for 2.0.0 yet. Loading the panel in Premiere 2026 on the Windows PC needs `PlayerDebugMode` on there first.

**Fully automatic?** Not claimed until a real run. After the one-time install, Add is designed to need no by-hand steps for words, times and names. The white style's glow is still dragged on by hand, and colours wait on re-exported templates.

## 1.16.1: The Premiere panel names why text can't be set, and keeps its test report

From the latest notes on [issue #3](https://github.com/media954/church-media-tools/issues/3).

**Import Styled Captions 1.0.5** ([download](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%201.0.5.ccx); the 1.0.4 panel offers it with **Update to 1.0.5**)

- **The cause, named.** On Premiere 27.0.0, 1.0.4's report showed the inserted Gold graphic exposes only Opacity, Motion and Vector Motion to plugins, with no text and no template component.
  - Adobe documents text editing (`MogrtText`) only for templates made in After Effects. It covers text, font, size and faux styles, but not colour.
  - There is no plugin API for Type tool graphics.
  - The panel now says this instead of "no editable text".
  - Gold and White, which were made in Premiere, can't be filled in by a plugin; they need rebuilding in After Effects.
- **The test report is kept.** **Insert test graphics** now saves its report apart from the last import. The report gives:
  - the host version and build, and where the templates came from;
  - the target track;
  - every component and parameter, the failing stage and the cleanup.

  It survives closing the panel and copies with **Copy test report**. Timeline names and paths are taken out.

### What was checked, and where

Browser mocks on the Windows development PC, not Premiere:

- `panel.test.html`: 41 checks pass. A new one covers the saved test report: kept apart, kept after reopening, copied without names, and no stray graphics.
- `core.test.html`: 40 checks pass, now including the 1.0.4 host report's exact components.

Still not tested in Premiere. Colours, and any route that edits text, wait on After Effects-made templates.

## 1.16.0: A livelier Download tab, a bluer grey, and a Premiere panel that updates itself

From the latest note on [issue #3](https://github.com/media954/church-media-tools/issues/3) and the requests that came with it.

**Media Tools**

- **The link bar's focus is quieter.** Clicking **Paste a video link** no longer draws a heavy ring. The bar takes a faint accent border and glow, and a thin accent line grows from the centre under it.
- **Loading a link is a proper loading screen.** While a link is read, the page centres on a large progress ring. It shows the percent in the middle, with two orbiting dashes and a slow breathing glow, plus what's happening and a **Cancel** under it.
- **Export options are cards, like Recent downloads.** Format, Quality, Subtitles, the folder, **Precise cuts** and **Even out loudness** are tiles that lift on hover and press in on click. Each shows its current value, and the folder tile has **Change…** in its corner.
- **Full video / A section is a sliding pill.** The highlight springs between the two, and each has a small icon that animates when picked.
- **A cleaner trimming timeline.** A thin rounded track, a soft accent band for the section, slim handles that grow on hover, and a playhead line with a dot. **At playhead** sets either end.
- **Tabs.** History now slides in like the other tabs. Heading letters now trail in the direction you move, and fade toward the far end, so the motion reads properly. Going to Settings, the tab highlight and underline squish and fade out instead of sliding; leaving Settings, they grow back in place.
- **Grey tone goes further toward blue.** The slider now runs Blue, Cool, Warm, and the old bluest setting is now the middle (the default). Saved settings move to the matching point on the new scale.

**Import Styled Captions 1.0.4** ([download](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%201.0.4.ccx); install over 1.0.3)

- **An update button.** On opening, the panel checks the repository for a newer version. If there is one, the version in the header becomes **Update to X**; one click downloads the `.ccx` and hands it to Creative Cloud's installer, or opens the download in the browser if that can't happen. **Troubleshooting › Check for updates** checks by hand.
- **Text problems are told apart** (1.0.3 on Premiere 27.0.0 stopped with "no editable text (TextLayer)"). The text control is searched more thoroughly: values wrapped more than once, Premiere's `MogrtText` class, and the value at the clip's start when the start value won't read. If it still can't be set, the message says which problem it is:
  - Premiere couldn't read the control, with Premiere's own error;
  - the control came back in a form the plugin can't set, with what it was;
  - there is no text control.
  Copy details and Insert test graphics now list every control, with component and parameter names, match names, value types and any read error.
- **A calmer panel.** Small labels instead of headings. **Start at** and **Words per caption** sit in one list with hairline rows. The version sits in the header, and Troubleshooting is a quiet footer.

### What was checked, and where

Automatic, on the Windows development PC. The Premiere checks are browser mocks, not Premiere:

- `Premiere Importer/test/panel.test.html`: 40 checks, all pass. New ones cover the three text problems (each keeps the host's error and the control list in Copy details, and leaves nothing behind), text wrapped twice, and updates. For updates: when current, nothing is shown; when newer, the package is downloaded, written as binary and opened for the installer; with no installer, the browser opens; a bad download is refused; offline stays silent.
- `Premiere Importer/test/core.test.html`: 40 checks, all pass.
- Media Downloader: 140 Python tests; the only error is the known one needing FFmpeg, which isn't on this PC. New checks cover the grey-tone scale and moving saved settings to it. The Windows preview was checked by eye: the link-bar focus, loader, export cards, toggle, timeline, Settings squish and blue tone.

**Not tested in Premiere.** Premiere 2026 (26.2.2) is now on the Windows PC. But with no Creative Cloud app or UXP Developer Tool there, the plugin couldn't be loaded into it, so nothing ran in a real Premiere. The update button's download and install, and the new text search on 27.0, still need the Mac. Run **Insert test graphics…** and share its report.

## 1.15.0: The Premiere panel checks every caption it adds, and gets simpler

From the latest note on [issue #3](https://github.com/media954/church-media-tools/issues/3) ("get a caption onto the timeline and simplify the panel").

**Import Styled Captions 1.0.3** ([download](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%201.0.3.ccx); install over 1.0.2)

- **A likely cause of "no captions" is fixed.** 1.0.2 asked Premiere to insert onto a track number that didn't exist yet and trusted that it would make one; nothing promises that. Now captions go on the first empty, unlocked video track above all clips, or a new one on top. After the first caption the plugin checks that the track gained exactly that graphic and nothing else moved. If not, it takes the graphic out and says to add an empty video track above the clips. It never falls back onto a track with media.
- **Every caption is read back.** After its text, length and name are set in one step, its start, end, name and text are read from the timeline. Only then does it count as added. Anything that fails after the insert removes that graphic again. The removal checks Premiere's answer and that the graphic is gone, keeps the editor's selection, and never deletes on an uncertain match.
- **Older Premiere text is written safely.** The JSON text value is replaced structurally, so quotes, backslashes and `$` signs in a caption are kept exactly.
- **Failures say where and what next.** The message under Add names the stage (preflight, sequence, track, template, insert, text, transaction, readback, cleanup), the caption, how many were added and checked, and what to do. **Copy details** copies a report without caption text, names or paths. The last report survives closing the panel and is in **Troubleshooting**. When carrying on is safe, the button becomes **Add the remaining N captions**. **Stop** stops between captions.
- **The timeline follows by itself.** The header shows **Timeline · name** and updates when the panel opens or gets focus, and every two seconds while idle. Update from sequence is gone. Add is never disabled by a stale "no timeline"; it reads the timeline again. If the timeline changed, it names the new one and asks for a second click before writing.
- **A simpler panel for a narrow dock.** One column, in order: the file (a big **Choose caption file…**, then the name with **Change** and a short count), the style with a small sample of the first caption, **Start at** (Timeline start or Playhead, with the start time shown for Playhead), and one wide **Add N captions to timeline** with its result right under it. Whole-caption files keep their timing unless **Split long captions** is ticked. Check template became **Insert test graphics…** inside Troubleshooting. It asks first and never runs by itself.

### What was checked, and where

Automatic, on the Windows development PC (no Premiere, no Mac). These are browser mocks, not Premiere:

- `Premiere Importer/test/panel.test.html`: 35 checks, all pass, rewritten for the new panel. The pretend Premiere now has clips, locked tracks, a selection and a clipboard. It covers one cue, then many, and a double click. It covers a timeline opened after the panel, a switch, and a changed timeline at Add; Playhead; and Stop with carrying on. It covers occupied and locked tracks, and a host that doesn't make the new track (graphic taken out, nothing left). It covers an ambiguous match never deleted, no `TextLayer`, text read back wrong, and a failed caption 3 with an honest count and a retry with no doubles and the selection kept. It also covers Copy details scrubbed, the report kept after closing, no clipboard, Insert test graphics asking first, and the 360 × 520 layout and keyboard order.
- `Premiere Importer/test/core.test.html`: 36 checks pass. New ones cover the structural text replacement, reading text back, error messages and codes, and scrubbing.
- Media Downloader is unchanged.

**Not tested in Premiere:** everything above that talks to Premiere. That includes installing the `.ccx`, whether `insertMogrtFromPath` makes the track, writing and reading `TextLayer`, locked-track detection, restoring the selection, the automatic refresh, copying with the clipboard permission, the fonts and glow, saving and reopening, and the real dock. The Mac checklist is at the end of `docs/premiere-styled-captions.md`.

## 1.14.0: The Premiere panel scrolls, and grouping moves into Premiere

From the latest note on [issue #3](https://github.com/media954/church-media-tools/issues/3) (related: [#2](https://github.com/media954/church-media-tools/issues/2)).

**Import Styled Captions 1.0.2** ([download](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%201.0.2.ccx); install over 1.0.1)

- **The panel scrolls.** In 1.0.1 it stopped at the bottom of the dock, so the lower settings and buttons were out of reach. Now the whole panel is one scroll area pinned to the panel's own edges, whatever size the dock or floating window is, and it scrolls by wheel, trackpad or keyboard focus. The page itself never scrolls, so nothing jumps when sections appear. Only the caption preview clips; long file names, statuses and the Check template report wrap.
- **Words per caption is chosen here.** Gold with black box uses the panel's setting wherever the file has word times; White single-word stays at one. The same `01 - PREMIERE CAPTIONS` file can be added again at another setting; each import goes on its own track.

**Media Tools**

- **Words per caption is gone from the Captions page**, along with its preview and the Rebuild SRT button that only existed to tune it. The Premiere file already keeps every word time the source has, so Premiere does the grouping at import, with no transcribing again. A words setting saved by an earlier version is ignored and cleared. The SRT for other editors groups up to 4 words. Subtitles timed only by whole sentences keep their real timing: the page says so when you choose them and offers **Generate word timings for this excerpt**. No word times are made up.
- **One obvious next step when captions finish.** The main button is **Show Premiere caption file**, which selects the exact `01 - PREMIERE CAPTIONS` file in Finder. Beside it are the file's name and "In Premiere, open Import Styled Captions and choose this file." **Other files** holds **Show SRT file**, **Show transcript for shorts** and **Open output folder**, and each file appears once. Buttons appear only for files the run has. A file moved or deleted since says so next to the files, and its button stops. A run without a Premiere file offers its SEND FOR SHORTS file (which the panel reads), or its SRT.
- **Buttons that go somewhere take you there.** One helper opens the right tab with its usual highlight, heading and entrance motion, opens any closed section, waits for the layout, then scrolls the content just enough and moves keyboard focus, once. It's used by Use this download for captions, Recent recordings, Generate word timings, New download, the history link, reloading a download and the background job's View button. Already on screen: focus only. Two quick switches end on the second. Background jobs and refreshes never move focus.

### What was checked, and where

Automatic, on the Windows development PC (no Premiere, no Mac):

- `Premiere Importer/test/panel.test.html`: 18 checks, all pass. New ones:
  - in frames 360 to 700 px high, the buttons and a long Check template report are reachable by scrolling and by focus;
  - the page itself doesn't scroll and nothing widens the panel;
  - a refresh doesn't move what's on screen, and a resize keeps the scroll area at the panel's height;
  - one word-timed file is added at 4 words, again at 2, and again in White single-word, each on its own track with its own number of captions.
- `Premiere Importer/test/core.test.html`: 32 checks pass.
- Media Downloader's tests: 140 run; all pass except the one that needs FFmpeg. New ones check that a remembered words setting is ignored and cleared, while a rebuild's own words still count.
- The Captions page in the Windows preview:
  - the words setting is gone, and the whole-sentence hint shows for uploaded subtitles;
  - a pretend run ends with **Show Premiere caption file** as the only primary button and the other files under **Other files**;
  - a moved file reports itself and disables its button;
  - the main file is chosen correctly for new, older, SRT-only and empty runs;
  - the navigation helper works from halfway down a page, with two quick switches, and for a target below the fold.
- The `.ccx` was rebuilt as 1.0.2. Its `manifest.json` says 1.0.2, and its `panel.css` and `main.js` match the source.

**Not yet checked**: scrolling in Premiere's real dock and floating panel, with a mouse wheel, a Mac trackpad and the keyboard, and after resizing; and the Mac app's Finder selection for Show Premiere caption file.

### For the editor's Mac

1. Quit Premiere, download `Import Styled Captions 1.0.2.ccx` from the link above, and double-click it.
2. Dock the panel short. Scroll to **Check template** with the trackpad, then with the mouse wheel, then press Tab until **Add captions** is in view. Float the panel, resize it, and check again.
3. Choose a `01 - PREMIERE CAPTIONS` file, add captions in Gold at 4 words, then change to 2 and add again: a second track with shorter captions.
4. In Media Tools, make captions. The finished screen should show **Show Premiere caption file**, which selects that file in Finder, with **Other files** below.

## 1.13.0: The Premiere panel starts in Premiere, and caption files are named by purpose

From the latest note on [issue #3](https://github.com/media954/church-media-tools/issues/3).

**Import Styled Captions 1.0.1** ([download](https://github.com/media954/church-media-tools/raw/main/Premiere%20Importer/release/Import%20Styled%20Captions%201.0.1.ccx); install over 1.0.0)

- **Starts in Premiere.** 1.0.0 stopped at start-up with `Option is not defined`, because Premiere's plugin engine has no `Option`. The panel now builds its menus and radio buttons with plain elements only (no `Option`, `replaceChildren`, `:checked` or `hidden`), wires its buttons first and once, and shows any start-up problem in a status line under the title. Saved settings that can't be read no longer stop it. It only runs as a demo when opened in a browser with `?demo`, never by accident.
- **Choosing a file doesn't need a sequence.** Premiere's own file picker opens; the file's name and timing (word timings, or whole-caption timing) show at once. A file that can't be used gets its own message and the earlier file stays; Cancel keeps it too. **Update from sequence** names the sequence it found, or says what to open. **Add captions** is enabled only with a usable file and a sequence, and says what's missing otherwise.
- **Safer adding.** If a caption's text or length can't be set, the graphic just inserted is removed again. Every caption must have an editable `TextLayer`. Add captions and Check template can't run at the same time, and a double click adds nothing twice.
- **Media Tools' colours**: the panel now uses the app's dark greys, its blue accent for the main button and focus, and its red for errors.

**Media Tools: caption files named by what they're for**

- New caption runs hold `01 - PREMIERE CAPTIONS - <title>.json` (the one to choose in the panel), `02 - CAPTIONS SRT - <title>.srt` (any editor) and `03 - SEND FOR SHORTS - <title>.json` (the same transcript, to send for picking clips). Review-only files stay in `Source and Review`.
- The finished Captions screen lists all three, says whether the run has word timings or whole-caption timing, and has **Reveal Premiere captions** as its main button, beside Reveal Captions SRT and Reveal Send for shorts.
- Earlier runs, with `<title> - SEND FOR SHORTS.json` and `<title> - Captions.srt`, still preview, rebuild and import as before; a rebuilt run gets the new names. The panel reads a file by its contents, so renamed files work.

### What was checked, and where

Automatic, on the Windows development PC (no Premiere, no Mac):

- `Premiere Importer/test/panel.test.html` (new): 14 checks of the real panel started as Premiere's engine starts it: no global `Option`, one click opens the picker exactly once, cancel, corrupt JSON, old and new file names, both timings, no sequence, Update from sequence, the style lock and restore, double-click on Add captions, a template without `TextLayer`, unreadable saved settings and missing Premiere modules. All pass; against the 1.0.0 panel, 13 fail.
- `Premiere Importer/test/core.test.html`: 32 checks pass, including the new file names, renamed files and corrupt JSON.
- Media Downloader's tests: 140 run; all pass except the one that needs FFmpeg, which this PC doesn't have. New ones cover the new names, earlier-named runs (preview and rebuild), rebuilding from either JSON, and rejecting the SRT and review files as rebuild sources.
- The Captions page in the Windows preview: the finished screen's three files, the timing and the Reveal buttons.
- The `.ccx` was rebuilt as 1.0.1 from the plugin folder; its `main.js` is identical to the source and has no `new Option`.

**Not yet checked in Premiere**: everything above that needs Premiere itself.

### For the editor's Mac

1. Quit Premiere. Download `Import Styled Captions 1.0.1.ccx` from the link above and double-click it to install over 1.0.0.
2. Open Premiere and the panel (**Window › UXP Plugins › Import Styled Captions**). The status line under the title should be empty or calm, and the Style menu should list both styles.
3. Click **Choose captions file…** once: the picker should open once. Cancel it: nothing should change.
4. Choose again and pick a `01 - PREMIERE CAPTIONS` file (or an older SEND FOR SHORTS file) with no sequence open: its name and timing should show, and Add captions should say to open a sequence.
5. Open a 1080 × 1350 sequence and click **Update from sequence**: it should name the sequence, and Add captions should become available.
6. Click **Add captions** and check the captions on the new track.
7. On a test sequence, click **Check template** and paste its report into the issue.

## 1.12.2: The Premiere plugin can be downloaded from the repository

- `Import Styled Captions 1.0.0.ccx` is now kept in `Premiere Importer/release/`, with a direct download link and a one-line `curl` command in [docs/premiere-styled-captions.md](docs/premiere-styled-captions.md#install). It's the same package `build.py` makes, with both templates in it.
- A GitHub release can still be made from it; that needs a GitHub sign-in the development PC doesn't have.

## 1.12.1: The two caption templates are in, and the plugin package builds

- The editor's two exported templates are now in `Premiere Importer/plugin/templates/` as `Gold with black box.mogrt` (Coolvetica) and `White single-word.mogrt` (Bebas Neue). They were pushed under the earlier names on the `premiere-caption-templates` branch.
- Their definitions confirm what the plugin expects: 1080 × 1350, one text control `TextLayer`, the fonts locked in the template, and no effects. So the glow isn't inside the white template, and is added to the captions after importing, as the panel explains.
- `build.py` now makes `Import Styled Captions 1.0.0.ccx` with both templates in it.

Not yet run in Premiere: install the `.ccx`, run **Check template**, and try a real import.

## 1.12.0: Import Styled Captions uses the editor's two styles

From the latest note on [issue #3](https://github.com/media954/church-media-tools/issues/3). Details in [docs/premiere-styled-captions.md](docs/premiere-styled-captions.md).

- **Two styles** replace the colour and box settings, each from a template the editor exported from Premiere (1080 × 1350, text control `TextLayer`):
  - **White single-word**: Bebas Neue 109, white, no box. It always uses one word per caption while chosen; switching back to Gold with black box restores your own words-per-caption setting.
  - **Gold with black box** (the default): Coolvetica 65, gold, black box, with the words-per-caption setting.
- **The template's look is kept.** The plugin only writes the words into `TextLayer`; the font, colours, box and position stay as designed. The templates have no colour control, so there's no colour setting; the doc explains the other ways to change a colour.
- **Glow.** If the white template doesn't bring its MotionPulse glow along, the panel says how to add it to every caption at once after importing.
- **Shape.** The panel warns when the sequence isn't 4:5, since the styles were designed for 1080 × 1350.
- **Check template** now tries both styles and reports the text control, the font Premiere uses, whether the glow came with the template, and whether other clips moved.
- The "Added N captions" message no longer disappears straight after adding.

### What was checked, and where

- `Premiere Importer/test/core.test.html`: 29 checks, including the one-word lock, the gold style's word setting, splitting cue-only files to one word, and the 4:5 design.
- The panel in a browser on a pretend 1080 × 1350 sequence: switching styles, the locked word count and its restore, the warnings, the preview, and remembering the choices after a reload.

**Still needs the editor's Mac**: the two exported `.mogrt` files must be copied into `Premiere Importer/plugin/templates/` (as `White single-word.mogrt` and `Gold with black box.mogrt`) before `build.py` can make the `.ccx`. Nothing has run in Premiere yet.

## 1.11.0: Import Styled Captions, a Premiere plugin (not yet tried in Premiere)

From [issue #3](https://github.com/media954/church-media-tools/issues/3). The code is in `Premiere Importer/`; how to install, use and check it is in [docs/premiere-styled-captions.md](docs/premiere-styled-captions.md).

- **One panel in Premiere** (Window › UXP Plugins › Import Styled Captions). Pick a Captions SRT, SEND FOR SHORTS.json or grouped-timings.json; it shows the file, whether it has word or whole-caption timing, the first caption and where it will go.
- **Look**: Words per caption (4 by default, 1 for one word at a time), text colour (white by default) and a black box behind the text (on by default). Bold, centred, low in the picture, with a preview at the sequence's shape. The look is remembered.
- **Placement**: file time 0 at the sequence start, or at the playhead. It warns when the captions run past the end of the sequence.
- **Timing**: word-timed files are regrouped to the limit, shown half a second early like the SRT, converted to whole frames once, with words on the same frame handled. Files with whole-caption timing can keep it, or have long captions split inside their own time, marked as estimated.
- **Safe**: the whole file is checked before anything is added. Captions go on a new video track, and the plugin checks that no other clip moved. Trying again after an interruption adds only the missing captions.
- **Check template** runs the prototype the issue asks for: one test caption at a known frame, trimmed, with text and colour set, box on and off, and a report of what Premiere did and its version.

### What was checked, and where

There's no Premiere on the development PC, so only the parts that don't need it are checked:

- `Premiere Importer/test/core.test.html`: 26 checks of reading, grouping, frame conversion, placement, validation and retries, on files made by Media Tools' own exporters (`Premiere Importer/test/make_fixtures.py`).
- The panel in a browser on a pretend sequence: file details, timing choices, warnings, the preview, remembering the look.
- `build.py` packages the `.ccx` and refuses to without the two caption templates.

**Still to do on a Mac with Premiere**: export the two caption templates (steps in the doc), run `build.py`, install the `.ccx`, run **Check template**, and try a real import. The GitHub release with the `.ccx` waits for those templates.

## 1.10.0: Grey lightness, heading motion, no Premiere style reminder

From [issue #4](https://github.com/media954/church-media-tools/issues/4) and [issue #1](https://github.com/media954/church-media-tools/issues/1).

- **Premiere style reminder removed** (#4). The **Premiere style** field on the Captions page is gone, and the finished screen no longer asks you to apply a named Track Style. The Captions SRT, the transcript for shorts and their **Reveal** buttons are unchanged. Settings saved by an earlier version still open; the old style name in them is ignored and dropped the next time settings are saved.
- **Grey lightness** (Settings › Appearance). A slider from **Darker** to **Lighter**; the middle is the look you had before. The sidebar, page, panels and buttons all move together, so they keep the same difference between them, and they keep their tint from **Grey tone**. The accent colour isn't touched. Text stays readable at both ends, the arrow keys move it in steps of 5, **Reset** goes back to the middle, and the choice is remembered.
- **Page headings settle into place.** When you switch tabs, the page's main heading (such as *Download a video*) starts with its letters slightly spread and closes up in about a fifth of a second, with the rest of the page. The end nearest the tab you came from stays still. Only the main heading moves; it happens once per switch, a quick series of switches lands on the last page, and with **Reduce motion** turned on in macOS the heading appears as it is. Screen readers read the heading as one name throughout.
- The Settings highlight keeps its glide to and from Settings, as you asked earlier, rather than the dip-and-fade from the note.

### What was checked, and where

Checked on Windows, in the look-only preview and with the Python tests:

- The slider at both ends with cool and warm greys, Reset, and the value after a reload. `test_activity.py` checks that lightness is validated (-100 to 100 in steps of 5), remembered, and kept separate from tone and accent.
- An old settings file with `premiere_style` loads and saves (`test_caption_limits.py`), and the Captions page has no style field.
- The heading in both directions: the first letter stays still coming from a tab on the left, the last from the right; letters end at their normal place, the plain text (with its kerning) comes back afterwards, and a fast switch settles the previous heading at once.

Not yet checked on a Mac: how the slider and animation look in the app's own window.

## 1.9.0: Words per caption, rebuilding captions and Premiere caption styles

From [issue #3](https://github.com/media954/church-media-tools/issues/3).

- **Words per caption** (Captions › Transcript and timing). Choose 1 to 12; 4 is the default and 1 shows one word at a time. It is a ceiling for the whole caption, however Premiere wraps it. Within it, captions end at a pause or punctuation where they can. No word is dropped, moved or respelled, and repeats stay. The setting is remembered.
- **Preview.** Below the setting, the first captions show as the SRT will have them, with their times. They come from the recording's newest caption run, or else from the subtitles saved with the download, and update as you change the limit or **Show early by**.
- **Rebuild SRT from Run NNN.** When a recording already has captions, this makes a new run at the new limit from the saved timings. It takes seconds: no transcribing, no audio. Earlier runs and the original transcript stay as they are. An excerpt keeps its times in the original video, and **Show early by** is applied once.
- **Subtitles timed by whole sentences** (most uploaded YouTube subtitles) can't be split exactly. They are kept as YouTube timed them, the preview marks the ones over the limit, and **Generate word timings for this excerpt** switches to transcribing on this Mac. A caption with no length no longer becomes an invalid cue: its words join the caption before.
- **The look is set in Premiere.** **Set the caption look in Premiere (first time)** on the Captions page, and [docs/premiere-caption-styles.md](docs/premiere-caption-styles.md), walk through styling the caption track (a start: Arial Bold, white, black box, centred) and saving it as a **Track Style** in Local styles, then applying it to each new SRT. **Premiere style** stores the name you used (such as *VF Box*) as a reminder, and the finished screen says which style to apply. Media Tools doesn't set fonts or colours, because nothing in an SRT carries them.
- The transcript for shorts and **START HERE.txt** record the words-per-caption limit.

### What was checked, and where

Checked on Windows:

- `Media Downloader/test_caption_limits.py` (19 tests), using a word-timed sermon transcript and sentence-timed subtitles in `Media Downloader/fixtures/`:
  - limits of 1, 2, 4 and 8, keeping every word in order;
  - punctuation and pauses, a repeated "Amen.", and a zero-length word;
  - cue-only subtitles;
  - a trimmed source at 30:00, rebuilt with the lead applied once;
  - rebuilding with a new limit while the earlier run stays unchanged;
  - the remembered setting, the preview, and rejected rebuild paths.
- The existing caption, grouping and downloader tests.
- The Captions page in the Windows preview: the limit and preview, the over-limit note and the word timings button, a run, the style reminder on the finished screen, and a rebuild into Run 002.

Still to check:

- In Premiere (not installed here): import a four-word SRT, save *VF Box* to Local styles, apply it to a second sequence, then save and apply a second style with the background off. The steps follow Adobe's January 2026 guide.
- On a Mac: a Whisper run with a word limit, and the bundle build.

Next, separately: a prototype of the gold spoken-word highlight from the After Effects workflow, in Premiere.

## 1.8.1: Version numbers

- **Versions are numbered.** Settings shows "Version 1.8.1" instead of a commit code, and the update check names the newest version the same way ("You have Version 1.8.0"). An app built before numbering existed still shows its build code until it updates.
- The number comes from the `VERSION` file in the repository and is recorded in each build (and in the app's Finder info). Updating still compares the exact build, so nothing is skipped if a number is reused.
- Earlier release notes are numbered back to 1.0.0.

## 1.8.0: Captions from YouTube, one folder per recording, and a transcript to share

From the rewritten [issue #2](https://github.com/media954/church-media-tools/issues/2).

- **From download to captions in one step.** When a download finishes, **Use this download for captions** opens Captions with that file chosen. Each saved item in a multi-link download has its own **Use for captions**. Captions also offers **Use latest download** with the file's name; after a relaunch that is the newest download that still exists. **Choose file…**, Recent and dropping a file on the Captions page all go through the same check, and choosing never starts a run by itself.
- **Drop a recording on the Captions page.** The app reads the dropped file's real location. One file at a time; a missing drive, a moved file or a file that isn't audio or video says so in red under the picker and keeps the recording you had. Drops are refused while captions are being made.
- **YouTube's own subtitles are the fast path.** **Make it from** lists, in this order: the subtitles saved with the download, each uploaded or automatic YouTube track (with its language), and **Transcribe on this Mac (Whisper)**. It picks saved subtitles first, then an uploaded track, then an automatic one. YouTube tracks need no setup and no speech model.
  - Automatic captions keep YouTube's per-word times. Their rolling repeats are removed without dropping lines that are really said twice. Uploaded and SRT tracks are timed by whole captions, and no word times are made up.
  - The original track is kept as YouTube sent it, beside the recording. If YouTube's subtitles fail during a download, the recording is still saved, and the track can be fetched again from Captions.
- **Whisper is the only transcriber.** The Original/Timing-trial choice is gone, along with its extra model and packages. Setup is about 3.5 GB.
- **Everything for one recording lives in one folder.** Downloads go to `<title> [video id]/Media/` inside the chosen destination (by default **Media Tools Outputs** in Downloads). Each caption run adds `Captions/Run 001`, `Run 002`, and so on. A run that fails or is cancelled leaves nothing behind. Names are made safe for every drive.
- **Two files per run, each labelled.** The finished screen lists:
  - **Transcript for shorts**: `<title> - SEND FOR SHORTS.json`. It stands on its own: title, source link and video ID, language, where the transcript came from, cue or word timing, and each caption's time. For an excerpt it also gives each time in the original video (12.5 s into an excerpt that starts at 30:00 is 30:12.5), and says when the excerpt's start is approximate. **Show early by** is recorded separately and never shifts these times.
  - **Captions SRT**: `<title> - Captions.srt`, with **Show early by** applied, ready to import.
  - **Reveal transcript for shorts**, **Reveal Captions SRT** and **Open recording folder** go straight to them. Review files sit in `Source and Review`.

### What was checked, and where

Checked on Windows (the app itself only runs on a Mac):

- Unit and end-to-end tests (`Media Downloader/test_captions_workflow.py`, 23 tests) with sample tracks: rolling YouTube VTT (including YouTube's one-space lines), JSON3 word times, uploaded SRT, multi-line cues and HTML entities, a run from an uploaded track with no speech model installed, a 30:00 excerpt mapping 12.5 s to 1,812.5 s, two runs numbering 001 and 002, a failed run leaving nothing, a subtitle failure keeping the recording, a Unicode file name, a missing drive, an unsupported file, and an older history item.
- The whole downloader suite (114 tests), apart from the FFmpeg export tests, which need FFmpeg.
- The Captions page in the Windows preview: Use latest, Recent, the track menu and its defaults, a YouTube run and the finished screen, a drop of several files, a missing drive, an unsupported file, a Unicode path, and a drop while a run is going.

Still to check on a Mac:

- Dropping a file from Finder onto the window (the new native drop handling in `App.swift`).
- Fetching real YouTube subtitle tracks with yt-dlp, uploaded and automatic, during a download and from Captions.
- A full Whisper run and its setup on Apple silicon.
- Building the bundle, and importing the Captions SRT into After Effects.

## 1.7.1: Pages slide in from the side you came from

- **The page entrance now slides and flows.** Content slides in the same direction as the highlight: going to a tab on the left, it moves right to left; going right, left to right. It cascades from the top down, each block a beat behind the one above (cards in a row go left to right), so the page flows in instead of moving as one piece. Long pages stay quick: anything below the first few rows arrives together, and only what's on screen moves.
- **The highlight glides to and from Settings** like it does between the other tabs, instead of fading out and reappearing. The longer trip to the gear takes slightly longer.
- Still only on a real tab change, cancelled cleanly on rapid switching, clickable throughout, and off with Reduce Motion.

## 1.7.0: Pages arrive in beats

- **Each tab has a short entrance.** On a tab change the page shows straight away: its heading rises a few pixels and settles, the main control follows a beat later, then the rest of the page. The whole entrance takes under a quarter of a second, and everything can be clicked while it settles.
- Download uses the title, preview and export options as its beats once a video is loaded. Captions: heading, recording picker, then timing and the Make captions bar. History: heading and search, then the results as one block. Settings: heading, Updates, then the other groups together.
- It plays only when you change tabs. Re-selecting the current tab, searching History and job progress leave the page still. Rapid switching settles on the last tab picked, and Reduce Motion shows the page directly.
- The title icon now moves with its heading instead of having its own rise, so it doesn't bounce twice. The tab icons, the highlight glide and the Settings dip are unchanged.

## 1.6.0: Livelier buttons and a working grey slider

- **The grey tone slider now visibly works.** Its warm end was only a couple of RGB steps from cool, so moving it changed almost nothing. It now blends to the warm grey from the brief (tuned to the same lightness as cool, so text contrast holds). The track shows cool-to-warm, and the knob grows while held and springs back.
- **Press squeeze is back.** Every button squeezes slightly when pressed and springs back; tabs squeeze only their word and icon. The trim handles and playhead never move.
- **Buttons come alive.** Buttons lift a pixel on hover (the white primary also glows). Recent-recording cards rise and cast a soft shadow. The page arrows lean the way they turn, the play icon grows, and the link icon tilts while you type a link.
- **Icons act out their tab.** When chosen, Download's arrow drops into its tray, Captions pops, History's clock winds back a full turn, and the gear turns half a turn. On hover each gives a small hint of the same. Each page's title icon rises in when the page opens, and the chosen accent's dot pops.
- **Underline restored** under the header highlight.
- Reduce Motion turns all of this off.
- Fixed in the previous version: the Windows preview didn't fill in the new grey setting, and the old Cool/Warm preference is now cleared once a slider value is saved.

## 1.5.0: Grey tone slider and quieter controls

- **Settings › Appearance** now has a Cool to Warm slider with a live preview and a subtle warm endpoint. The slider and accent are saved independently. Existing Cool and Warm selections carry forward to their corresponding endpoints.
- The highlight glides between Download, Captions and History at stable tab widths. It dips and fades when entering or leaving Settings. The destination appears with a short fade, and Reduce Motion switches directly.
- Buttons use quieter surfaces, tighter colour feedback and no press bounce. The selected tab has a single accent surface, and the Media Tools name stays visible at the minimum Mac window width.

## 1.4.0: Navigation, appearance and update restart (December 8, 2026)

From the revised prompt on [issue #1](https://github.com/media954/church-media-tools/issues/1).

- **Tab highlight, by destination.** Between Download, Captions and History the highlight stays visible and glides across, resizing to the new tab (220 ms, ease-out), including Download straight to History. To or from Settings it dips: it sinks and fades out, moves while invisible, then rises and fades in under the gear or the tab. Choosing the tab you're on leaves it still. Rapid clicks continue from where the highlight is; Reduce Motion places it directly.
- **Updates restart by themselves.** After **Update now** finishes building the new copy, the status says "Update ready. Restarting…" and the app quits, swaps in the new version and reopens once — no second click. If a download, captions run or other job is going, it says what it's waiting for and restarts when that finishes. The server re-checks for running jobs at the hand-off and starts the swap only once per update. If the restart doesn't happen, the current version keeps working and **Try restarting again** appears with the reason. **Check for updates** still only checks.
- **Cool grey and Warm grey** (Settings › Appearance › Colours). Cool is the default. Warm uses the brief's starting values, tuned to the same lightness as Cool. Each swatch shows a tiny canvas, card and control. Greys and accent are separate choices; both apply at once and are remembered, including on the very first frame after relaunch.
- **Destination icons.** Download (arrow into a tray), Captions (a video frame with two subtitle bars), History (a clock with a return arrow) and the Settings gear appear in the header and again at the start of each page's title. Muted at rest, accent when chosen; hidden from screen readers, which keep the text names.

Not yet done on a Mac: the recordings (continuous slide and the Settings dip), both greys with every accent after relaunch, the icons at toolbar size with labels covered, and an update completed while idle and while a job runs (opening exactly once).

## 1.3.0: Visual polish (December 8, 2026)

From the polish brief in [issue #1](https://github.com/media954/church-media-tools/issues/1).

- **Deeper greys.** Canvas, panels, cards and controls are one step darker; dividers and resting borders are a little stronger so fields and buttons stay recognisable.
- **The tab highlight fades between tabs.** It sinks and fades out under the tab you leave (90 ms), jumps while invisible, then rises and fades in under the tab you chose (130 ms). It never crosses the gap. It works the same left, right, and into or out of Settings, where it sits under the gear. A second click mid-way ends on the latest choice; Reduce Motion places it directly.
- **One focus outline in the link box.** Typing in the link field outlines only the field; Tab to **Load video** moves the ring to the button. The bar around them keeps its plain border.
- **No accidental text selection.** The header, tabs, buttons, icons and toggles can't be highlighted by dragging. Fields, paths, status messages, transcripts and error details can still be selected and copied.
- **Buttons have consistent jobs.** White filled = the next step. Secondary buttons lift on hover. Icons tint on hover. Cancel buttons say what they cancel (**Cancel download**, **Cancel captions**, **Cancel update**) and use red, which is now kept for cancelling and errors. Keyboard focus draws an accent ring; disabled buttons stay still.
- **Stronger wordmark.** Larger logo (32 × 27 px) and "Media Tools" in the Mac's display face at 17 px semibold. Controls keep DM Sans.
- **Settings › Appearance: accent colour.** Blue (default), Violet, Mint or Apricot, made from the blue in OKLCH (same lightness, similar chroma, new hue). The highlight, focus ring and hover tint follow it. It applies at once, is remembered across relaunches, and works as a keyboard radio group. Status colours don't change.

Not yet done on a Mac: the review pass in the native app (Download → Settings → Captions and back, rapid switching, Reduce Motion, every accent at both window sizes, Cmd+C on an error) and the before/after screenshots and recording.

## 1.2.0: Captions, preview and polish

- **Lyrics is now Captions.** The tab, page and buttons say Captions (**Make captions**, **Set up captions**), since it works for any recording, not just songs. Output files and folders are unchanged. The download subtitle option is now called **Subtitles** so the two don't get mixed up.
- **Show early by** starts at 0 seconds and has large − and + buttons (hold to keep stepping) instead of the small arrows.
- **Show After Effects scripts** is gone from the Captions page.
- **Download preview** shows the video's thumbnail only; it no longer fetches still frames as you move the playhead.
- **Export options** is open by default.
- **Live download status.** Beside "Downloading" the status line says what is happening now: which track (video or audio), how much has arrived and how fast, or steps like "Talking to YouTube" and "Joining the video and audio".
- Buttons squeeze in slightly when pressed and spring back (off when the Mac's Reduce Motion is on).
- **Top tabs:** the highlight and underline slide smoothly to the tab you pick (stretching toward it, then settling), and only the tab's word squeezes when pressed.

## 1.1.0: Downloading improvements

- **Download engine updates without a rebuild.** Settings › Downloading › **Update download engine** installs the newest yt-dlp into Application Support. It checks the newest version on PyPI, checks the file against PyPI's checksum, and checks that the new version starts before using it. The app also checks once a week on its own. **Use previous version** undoes a bad release, and the weekly check won't reinstall that version.
- **Plain-English errors.** Private, age-restricted, sign-in-only, removed, region-blocked and rate-limited videos each say what happened and what to do. So do unsupported links, site changes ("Update the download engine") and a full disk. yt-dlp's full output stays under Details.
- **Sign in with your browser** (Settings, off by default). Uses Chrome, Safari, Firefox, Edge or Brave's sign-in for private or members-only videos. Safari needs Full Disk Access for Media Tools; Chrome asks once for Keychain access.
- **Several links at once.** Paste up to 20 links into the link box and press **Download N videos**. Each link is saved as a whole video with the current export options, and gets its own row with its result. One failure doesn't stop the rest.
- **Even out volume** (Export options). Levels the sound to −16 LUFS so clips from different channels play back at a similar volume. Only the audio is re-encoded. Not offered for "Original audio".
- **Retry after a dropped connection.** yt-dlp retries short drops itself; longer ones are retried twice more and continue the partly downloaded file.
- **Copied links.** Coming back to the app with a video link copied offers **Use copied link** under the link box. The app only ever reads supported video links from the clipboard.

## 1.0.0: Workspace and tab refresh

- **Download** opens with the link field and recent downloads. Once a video loads, **Export options** sits below the preview and shows the format, quality and destination at a glance. Open it to change those settings, captions or precise cut. The trim fields stay with the timeline when the window is short.
- **Lyrics** keeps recording selection, recent recordings and timing settings together. Completed runs still offer **Reveal grouped SRT** and **Show output folder**.
- **History** can be searched by title, source, format or date. **Settings** keeps the update and version controls.
- A compact job bar shows progress, **View job** and **Cancel** when you switch away from a running download, lyric job or update. Reconnection keeps the known stage and progress visible.

### Lyrics setup on existing builds

On December 7, a first-time Lyrics setup failed on build `e5f6be8`. The Python bundled with that installation lacked `ensurepip`, so virtual environment creation stopped before the speech models downloaded. The setup log reported a failure during “Creating Python environment.”

The affected Mac was repaired using the previously installed, matching lyric packages and both local models. A short spoken sample completed Whisper transcription and Timing trial and produced a grouped SRT. This was a local repair. Clean-install error handling and packaging are tracked separately from the tab work. A future build should either include a Python runtime with a working pip bootstrap or provide its own, then test **Set up lyrics** from an empty application-support folder.

**Fixed:** **Set up lyrics** no longer needs `ensurepip`. It creates the environment without pip, then installs pip with the app's own Python, or with PyPA's official `get-pip.py` if that isn't possible. **Repair lyrics setup** uses the same steps. Still to test on a Mac: setup from an empty application-support folder.

### Review reference

The original review documents short-window trim, job recovery, save and history behavior, model setup, update recovery, and the tab proposal. This release focuses on the workspace and navigation. [Media Tools UX review and tab layout proposal](https://github.com/media954/church-media-tools/issues/1)
