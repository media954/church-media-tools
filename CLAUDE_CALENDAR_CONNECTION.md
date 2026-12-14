# Claude implementation brief — Google Calendar setup and download focus

Pull current main and read the repository instructions. Implement and test these changes in the existing Media Tools Mac app. Reviewed against 1.30.1 (7cf1f10). Preserve unrelated work and follow the normal build and release process. This brief alone does not change the app version.

## Correct the reference

The earlier screenshots showing tasks were from Chaser. Use them only for My tasks. Google Calendar is the calendar reference and the source the user wants to connect. Keep the existing Month and Week views, local tasks and services. This pass is about connecting reliably. Keep the existing hourly upstream sync and read-only EventKit integration. Do not infer a live Chaser connection from screenshots or introduce another sync job.

## Reproduce the reported failure

With Calendar Full Access already granted in macOS, Try again does nothing until the user clicks Connect calendar again. In Media Downloader/assets/dashboard.js around line 683, Try again sends refresh. In Media Downloader/App.swift lines 51–104, refresh with no VFChurchCalendar returns without a callback. A stale ID keeps retrying the same missing calendar. Only connect opens the picker, and cancelling or submitting the placeholder returns silently. Permission and source selection are separate. Fix the entire path, including returning from System Settings.

## Expected experience

1. On the first intentional visit to Calendar OR My tasks, open the view immediately and start one shared connection flow. Keep local work usable. Never prompt on launch, Home, a timer, a background refresh or an incidental render. Debounce rapid tab changes and concurrent native sheets.
2. Reuse a valid saved calendar immediately. If access is undecided, ask once via the native permission sheet and continue the same flow after approval. With Full Access, go straight to resolving the source. If denied or restricted, explain the next step accurately. After a user-initiated trip to Settings, recheck on return and resume that pending connection once. Try again must run this same recovery flow even without an ID.
3. Automatically select and remember the user's synced Google church calendar when uniquely identifiable. Prefer the existing saved identifier, then a reliable unique match to the intended Google calendar. A generic CalDAV source, the first calendar, or the Mac default alone is insufficient. If uncertain, show a single compact chooser with calendar and account/source names, preselect the best candidate and make confirmation easy. Never guess between accounts or scan unrelated event contents to identify a calendar. If Google is missing from macOS, explain how to enable Calendars for that account in Internet Accounts and offer a working retry.
4. Confirm the selected calendar visibly in both views and read immediately. Distinguish connected with zero matching deadlines from permission denied, unavailable source and read failure. Show last successful read, Change calendar and Disconnect. Keep the current VF tag, all-day and Slack URL checks. Ordinary Google events stay private. If the feed is empty, explain that only tagged VF deadlines appear and rereading cannot force the hourly sync.
5. Return a terminal result for every interactive request, including cancellation, no calendars and stale IDs. Prevent double prompts, stuck spinners and outdated callbacks. Disable Connect until a real choice is selected. Cancel leaves an existing valid connection intact. After dismissal, offer a visible manual connection in both views without nagging on every switch. Respect explicit Disconnect across restarts until the user reconnects. Clear old rows on disconnect or source change. A transient failure for the same source may retain clearly marked stale rows. Background refresh must stay silent.

## Download field

The Video link field should show no blinking caret until the user clicks it or deliberately tabs to it. Keep the field and placeholder visible. In Media Downloader/assets/interface.js audit startup focus (1405), clipboard dismissal (936), New download (277), History Load again (985) and navigation focus restoration. Separate navigation, scrolling and loading from focusing the input. Preserve paste, keyboard navigation, visible focus, clipboard suggestions and history loading. Avoid CSS that merely hides an active caret. Check that typing after navigation cannot enter text into the field unintentionally.

## Remaining review fixes from 1.30.1

- server.py /history still throws TypeError for a JSON null root. Validate the list and record field types consistently for startup, history search and retrieval. Preserve the damaged file recovery behavior.
- updater.py check consumes the failure marker before latest succeeds. A failed GitHub check loses the previous installation error. Preserve it through offline checks and retries. Keep actual update failures visible in tools.js until a new attempt or explicit dismissal.
- server.py /cancel returns success and mutates retained finished jobs. Reject terminal states before changing the job. Test a real retained done, cancelled and error entry in addition to an unknown ID.

## Verify before pushing

Use synthetic fixtures and a mock native bridge. Test both entry tabs, Full Access with no ID, valid saved ID after relaunch, stale ID, unique and ambiguous matches, no Google source, permission grant and denial, return from Settings, retry, cancel, explicit disconnect, rapid switching, late callbacks and zero matches. Verify the download focus paths with mouse and keyboard. Add regression tests for the three review findings. Run the Python and navigation suites and build the Mac app where available. Report which checks ran and which still need a real Mac. Never reset real permissions, modify production calendars or tasks, send messages, or commit personal data. Summarize the resulting first-run flow and any limits on reliable Google account identification.
