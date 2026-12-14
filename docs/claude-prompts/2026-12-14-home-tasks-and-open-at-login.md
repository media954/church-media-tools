# Focus Home on current work and add Open at Login

Requested from the Mac on Dec 14, based on Media Tools 1.30.1. Please implement these changes, run the app and navigation tests, and push the app release through the usual release process. Keep this pass to the dashboard layout, calendar separation and Mac login preference. Leave external task integrations and their action buttons for a separate follow-up.

## Home

- Give the main area to actionable work in both windowed and full-screen layouts. Show overdue and due-today tasks by title, with clear due dates and the existing working task controls. Keep a single primary list even in full screen. Keep Projects, Services and Calendar reachable from the dock. Remove the full-screen mini calendar and competing overview columns from Home.
- Keep “View the week” visible on Home, including when there are no tasks. It should open the current Calendar week with the existing Back to month behavior.
- Keep Upcoming small and quiet. Use a few compact date and count pairs for the next populated dates, for example “Tue 15 · 2” and “Fri 18 · 1”. Include the next task title as a short preview when space allows so the user can tell what is coming. Avoid a row of empty days or a bare countdown like “6 days”. Clicking a summary should reveal those tasks in My tasks. Keep it usable when nothing is due today. Hide it when there is no future work.
- Compute Upcoming from the full future task queue, independently of how many current rows fit. Preserve access to overflow and make sure the dock never covers the last row.

## My tasks and Calendar

- Each fresh visit to My tasks starts with all open tasks, including overdue, today, two days away, one or two months out, later and undated. Keep search, filters, grouping, details and completed work accessible. A filter from a shortcut must be visible and easy to clear.
- Imported church calendar deadlines belong exclusively in Calendar. Exclude them from Home, Upcoming counts, My tasks, search, Projects and non-calendar status messages. Separate by origin, not title or source label. Preserve local tasks and other task sources even when their titles match imported events.
- In Media Downloader/assets/dashboard.js, render currently merges calendarRows into allRows before filtering. Keep the task queue independent and combine calendarRows only for Calendar. Preserve Calendar’s current month and week layouts, services, dated tasks, sync, deduplication, stale state and detail actions. No Calendar redesign.

## Open at Login

Add an “Open at Login” switch in Settings for this Mac. When enabled, Media Tools should open normally to Home once after the user signs into macOS, including after a restart. Allow turning it off. Respect existing login settings and leave unregistered installations off until opted in.

- Use the native macOS 13+ ServiceManagement SMAppService.mainApp registration, guarded for supported systems. Read the actual OS status on launch and when Settings regains focus. Use the existing native bridge in Media Downloader/App.swift and return the actual result to the UI.
- Show pending approval or registration errors clearly, with a way to open the relevant System Settings pane. Provide manual Login Items guidance on unsupported systems. Never report success from a saved preference alone.
- Respect removal in System Settings. Avoid duplicate entries, duplicate app windows or local servers, and automatic relaunch after Quit. Check the bundled app identity and update flow so upgrades preserve the user's choice.
- Apple reference [SMAppService](https://developer.apple.com/documentation/servicemanagement/smappservice).

## Verification and handoff

Update Media Downloader/test/nav.test.html for the intended behavior, including calendar-only rows due today and in future, duplicate titles, future tasks at +2 and +60 days, no current tasks, full screen, compact windows, and View the week. Keep coverage for calendar details and stale data inside Calendar. Test the login preference with mocked enabled, disabled, pending, unsupported and failure states. Run the applicable suites and report results.

Leave a Mac checklist for testing a real sign-out/sign-in, manual disable, relaunch and app update. Distinguish mocked checks from tests actually run on macOS. Include the release version and commit in the handoff.
