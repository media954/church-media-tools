# VF Media Home redesign • Mac handoff • 13 December 2026

**Claude Code, take this through implementation, tests and the normal app release.** This is the product owner's design brief and the Mac review of Media Tools 1.24.2. Start by reading this whole file and the current repository instructions. Pull main safely, preserve local work, and inspect any commits since the baseline below. If newer work exists, adapt this plan to it. Do not revert unrelated changes.

## The decision

When I open the app I want to know **what I need to do next**, then act on it immediately. Show one calm, ordered list of work that is mine. Give it a small supporting area and subtle dividers. Make the important content fit at every supported window size. Move overflow behind **View all**. The main action, first tasks and route to the full list must always be easy to reach.

These choices came directly from the interview. Treat them as settled.

- My own tasks and anything assigned to me in Chaser / Slack belong together. Include work I assign to myself. Exclude work belonging only to other people, even if I created the assignment for them. A mention or message is not by itself an assignment.
- Due dates decide order. Overdue comes first. No separate priority-ranking exercise or manual pinning required.
- One main list, a small secondary area and quiet dividers. Keep task actions visible when space is tight. The user did not select a permanent service panel as the second column.
- Aim for a polished, restrained Mac productivity app. You can remove, combine or relocate panels, docks and navigation. Exercise design judgment. Do not ask the user to choose fonts, component shapes, breakpoints or placement.
- Work within the existing app. Preserve the regular in-app Update route. Give short progress reports while working, explicitly say what is done, untested or blocked, and say when work has stopped. No silent waiting.
- The user already approved pushing tested app updates through the existing release process. This is a public repository. Keep all real task records, user names, workspaces, Slack URLs, service data, credentials and machine paths out of commits and screenshots.

## State of the project

Review baseline [1.24.2 at 7ae8946](https://github.com/media954/church-media-tools/commit/7ae89464067d29cf6e5a612da3c1075a0ebc14dd). The installed Mac copy and main were both on this version when reviewed. This handoff is documentation only. The previous rollout used the app's normal updater and the installed signature was verified.

| Version | What actually shipped |
| --- | --- |
| 1.23.8 | Existing Media Tools app and version-based self-update flow. The Premiere panel releases independently. |
| 1.24.0 | VF Media Home inside Media Tools. Local profile, tasks, project grouping, service checklists, calendar, quick actions. No Chaser sync. |
| 1.24.1 | Center Home tab between Download and Captions. History beside Settings. Brand also returns home. |
| 1.24.2 | Center Home is a house icon with accessible name and tooltip. Home shares the app's DM Sans, panels and Appearance controls. Wider layout for tools and side-by-side sections in Captions and Settings. Project tiles are folder summaries. |

**Phase 1 is still open.** The user disliked the earlier monochrome-only Home and still finds the layout unsatisfactory after the theme fix. Preserve the shared theme, small-window usability and centered house icon. Do not rebuild the standalone black mockup, import dummy projects, create another application or rewrite in SwiftUI. The native shell is Swift/AppKit with WKWebView. HTML, CSS and JS render the app. Python owns local data and jobs.

The broader roadmap includes live Chaser integration, richer projects with folders and thumbnails, recurring services, customizable prep and workspace launching. Solve the task-first Home and its data model now. Establish a real path to the user's assigned work. Do not turn this pass into a rewrite of the media tools, Premiere panel, service automation or a new cloud backend.

## Mac review and design research

The 1.24.2 preview was checked on Mac with sample data in a 1200 × 820 content window and full screen. Blue and Mint followed the shared theme. All five top-level destinations opened. The 110 tests run on the Mac passed for that baseline. These are historical results only. Run the new code's tests independently.

What the current screen does poorly, even with the right colors:

1. The first read is a greeting, two selected Home destinations, four framed panels and a sidebar. A service button gets the strongest fill. The most important task looks like any other row.
2. Today’s focus simply sorts incomplete tasks ahead of completed ones and slices three. New tasks are prepended. No due date exists. With one open task, completed work can occupy the other two slots. That is not a reliable way to decide what to do next.
3. Quick actions repeats Download and Captions. The one unique action, opening the output folder, deserves a smaller home. Recent projects derives from distinct project strings in task order, not actual last-opened projects. Large folder tiles spend a lot of space on little information.
4. At full screen, grid rows grow to 352 px and action rows to 68 px with space-between. More height mainly creates gaps. A wide, short window still needs a compact composition. At 960 px the sidebar becomes a wrapping strip. The single-column rule below 710 px is below the native minimum window width. Sizing against the outer viewport ignores side navigation, the job bar, wrapped content and dialogs.
5. The calendar is a local service schedule. Prepare workspace opens Services. Existing data has no evidence of true project activity or live Slack sync. Use accurate labels.

| Reference and primary source | Useful principle | Application to VF Media |
| --- | --- | --- |
| [Things for Mac](https://culturedcode.com/things/features/) | Separate time horizons and use headings to organize work. | Let date groups and aligned rows supply structure. Avoid a panel around every group. |
| [Linear's redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) and [UI refresh](https://linear.app/changelog/2026-03-12-ui-refresh) | Consistent headers and quieter navigation keep attention on the work. | Dim navigation relative to the first task. Use one current-view indication per navigation level. |
| [Microsoft To Do, My Day](https://support.microsoft.com/en-us/todo/my-day-and-suggestions) | One short working list can draw from existing lists. | Present a unified projection of personal and assigned work. Preserve each source's identity. Never clear tasks at midnight. |
| [Frame.io workspace overview](https://help.frame.io/en/articles/9101001-workspace-overview) | Compact navigation can provide context for the main collection. | Put the project name beside the relevant task. Keep project browsing in Projects. |
| [Apple layout guidance](https://developer.apple.com/design/human-interface-guidelines/layout) | Adapt to resizing and keep very wide layouts easy to scan. | Use actual available space, readable line lengths and bounded columns. Resize continuously, including on external displays. |

Borrow the reasoning. No copied branding, assets or pixel-for-pixel clones.

## Design to implement

**Recommended composition.** One task workspace. A persistent app toolbar above a quiet planner navigation area. In the main column, a short heading such as **My work**, a muted local date, a single clearly visible **+ New task** action, then the first actionable task. No large welcome banner. Keep display-name editing available in a profile control.

- Preserve the top bar order and centered house-only control, its tooltip, accessible name, current state, focus indicator and existing glider. The logo still opens Home. Keep Download, Captions, History and Settings one click away. No second active Home icon in the planner. Use the house for the overview. My Tasks can become **All tasks** and is the destination of View all.
- Keep Projects, Services, Calendar and profile reachable. Prefer a slim unboxed navigation column on wide windows. In compact mode collapse it into a labeled Workspace menu with keyboard access, Escape, focus return and a current-section indicator. Avoid a second wrapping tab bar, a floating dock or a row of unlabeled icons.
- Make the first incomplete task the strongest content. Use a real checkbox, descriptive task title, project if present, quiet source text, and an aligned due label. Place primary text before metadata. Distinguish overdue with words and color. Give only the first row slightly more emphasis. Avoid repeating that item in a hero and the list.
- Use a few fine separators, shared background and card tokens, and a restrained accent. Keep the panel treatment where grouping helps. One main surface and at most one lighter supporting surface. Use the existing DM Sans weights and type scale. As a starting point use 20–23 px heading, 14–15 px task titles, 12–13 px metadata, 40–50 px rows, 16–24 px section spacing. Match the app's existing scales at each breakpoint. Avoid pure-black overrides, new typefaces, decorative gradients, heavy shadows, huge day counters and expanding gaps.
- **Secondary area is a design recommendation.** Keep all assigned work in the primary list. Beside it use a compact **Coming up** summary with actionable links to the next dated work beyond the visible slice, grouped by day with counts. Do not repeat the same tasks. If useful include one small next-service line with date and readiness linking to Services. No service scheduled means omit that line. If there is nothing useful here, collapse this area. Never reserve a large empty rectangle. When space is short, let View all carry this function.
- Remove the full Quick actions panel. Retain Open download folder next to the relevant Download controls or in a visible menu. Remove the oversized recent-project tiles from Home. Preserve project grouping, completion counts and project editing inside Projects. Do not represent task groups as file folders you can open.
- Empty account should show one useful invitation to add the first task and a compact source status if applicable. No four empty panels. When all work is complete, show a calm completion message, access to completed items and New task. Loading, no data, offline and connection failures must be distinguishable.

## Responsive behavior is a release criterion

“Fit” means the overview's essential work is visible at once, with no clipped controls, horizontal scrollbar or need to scroll just to find the primary action. It does not mean squeezing unlimited tasks into the window. Full lists and legitimately long secondary pages can scroll vertically.

| Available space | Target behavior |
| --- | --- |
| 760 × 620 minimum native window and other short windows | Compact toolbar, Workspace menu, one task column. Keep New task, first actionable rows and View all in the first viewport, including with the job bar. Reduce previews before reducing legibility. |
| Roughly 900–1150 px wide | Use main list first. Introduce inline supporting information only when it fits cleanly. A short wide window still gets short-window behavior. |
| 1200 × 820 typical working window | One dominant list with a narrow supporting area if populated. Target approximately 6–9 tasks where available. Leave breathing room without empty filler. |
| 1440 × 900 through 1920 × 1080 and beyond | Bound the working area, center it and align headings and rows. Use extra height for more real work, not taller cards. A list around 680–860 px and context around 250–320 px are starting ranges. Avoid forcing the eye across a whole display to match a title with its date. |

Implementation guidance:

1. Measure the actual available content box of the visible workspace. The app uses a three-row shell for the bar, workspace and background job. Account for padding, the action header, group labels, footer and active job bar. Avoid subtracting a single fixed number from 100vh. Use intrinsic CSS sizing, minmax(0, 1fr), min-width: 0 and container queries where supported. Include a WKWebView-compatible fallback.
2. Choose a preview prefix that fits the real rendered rows. Reserve space for View all when items remain. Include variable group-header heights. Never render a heading with no rows, split the last row, or hide reachable content under overflow:hidden. Distinguish remaining open count from total completed work. Use a stable link such as **View all tasks (12)** with an unambiguous count. If only one task is left, do not stretch its row.
3. Recalculate after resize, full-screen transitions, font readiness, source changes, task edits, date rollover and job-bar changes. Coalesce DOM measurements and writes and avoid observer loops. Do not discard focused input, reset the selected project, close a menu or lose keyboard focus when the layout changes. A hidden tab may measure zero. Lay it out again when visible.
4. Keep long names readable. Let titles use two lines if needed, move or elide optional metadata first, and offer the complete title through an accessible detail or editor. Preserve checkbox, due state, create action and View all. Make the task dialog fit with reachable Save/Cancel even in short windows. Respect reduced motion, visible keyboard focus, VoiceOver labels, and lightness, tone and all six accent settings.
5. Preserve media workflows. Check Download both idle and with a loaded video, trim controls, export, Captions, History, Settings, planner subpages and the active-job bar. Correct any real overflow. Keep previews proportional and avoid double scrollbars. No indiscriminate global CSS zoom, transforms, reduced minimum window size or fixed-height layouts.

## Task data, ordering and interactions

- Add an optional **Due date** to create and edit for local tasks, with a clear/remove action. Save a validated local calendar date such as YYYY-MM-DD or a consistent empty value. Accept old records with no due date. Preserve title, project, done, displayName, services and settings. Reject impossible dates on the server without clobbering saved state.
- Use local calendar comparisons for date-only values. Do not turn a date string into a UTC midnight that displays a day early. For remote timestamps preserve their instant and convert for local display according to source semantics. Date-only tasks due today become overdue tomorrow. A missing due date stays unscheduled. Refresh after sleep and midnight without interrupting edits.
- Default open-task order across all sources is **Overdue → Today → Upcoming → No date**. Earliest due first, including oldest overdue. Use a stable deterministic tie-breaker, preserving existing relative order for equal dates. Never let a feed refresh reshuffle equal tasks arbitrarily. Never silently invent a date. Completed tasks leave the Home queue and stay accessible in All tasks with a reopen action. Keep undated work visible when no dated work exists.
- Compact labels may say “2 days overdue”, “Today”, “Tomorrow” or a short date. Give an exact date in details. Only show group headings that help. Keep title click separate from completion. After completion advance focus to a useful next control and pull the next item into the available space. Provide feedback and a recovery route on failed save.
- Example acceptance fixture, entirely fictional. Set local today to a fixed Wednesday in tests. An assigned task due Monday ranks ahead of a personal task due Tuesday, then an assigned task due today, a personal task due Friday and an undated task. A completed task from Sunday and another person’s overdue assignment never appear on Home. A single self-assigned task also linked in Slack appears once. Test both empty and populated accounts.

## Chaser / Slack handoff

**Product intent is one personal queue.** Keep source and project separate. A task could be from Chaser, belong to a project, and link to Slack. The existing app does not have this integration yet. Do not display invented accounts, a green “Synced” dot, mock data in production or a connected state inferred from an empty response.

- Inspect the repo and available authenticated integrations first. [Chaser documents its MCP service](https://www.trychaser.com/mcp) and [Claude's Chaser connector](https://claude.com/marketplace/connectors/chaser) lists task operations. The documented endpoint is https://api.trychaser.com/mcp. This is a research lead. A connector authorized in Claude does not automatically authorize the installed Mac app. Confirm supported client access, scopes, identity, pagination, assignment filters, due-date semantics, completion and source links before coding a live path. Do not assume an undocumented REST endpoint.
- Prefer a small normalized read adapter. Include a stable source and workspace-scoped record ID, owner/assignee identity, title, due date or timestamp, completion, project and a verified origin link when available. Resolve the signed-in user by stable identity, never display-name matching. Include personal items and tasks with that person among the assignees. Show direct Slack task assignments only where an authorized source can reliably identify them. Do not mine unrelated chats, mentions or reactions for inferred assignments.
- Deduplicate Chaser and Slack representations by canonical IDs or verified shared references, never just the title. Distinct same-name tasks must stay separate. Respect the user's personal completion state for multi-assignee work. Do not complete for everybody. Use a verified provider permalink to open the original when available. See [Slack deep links](https://docs.slack.dev/interactivity/deep-linking/). Avoid posting messages or changing live team tasks during testing.
- Preserve the app's local mode. Keep provider credentials outside the web view, repository, logs and dashboard.json. Use approved storage such as Keychain and minimal scopes. Do not reuse another app's tokens. Do not send private tasks to a model or require an AI subscription to render the Home screen.
- For connected sources, surface a quiet last successful refresh and an actionable retry on failure. Do not erase local tasks or mistake a failed fetch for a successful empty result. A cached source must be labeled stale. Remote-only rows must never accidentally become ordinary local tasks when saving a local edit. Use authorized per-user completion only if confirmed, otherwise open the source with an honest read-only state.
- If live access is unavailable, finish and test the responsive local layout and dates. Provide the adapter boundary and test fixtures, state exactly which provider contract or authorization is missing, and keep the live connection as explicit unfinished work. Do not block the UI release on provider credentials or claim that live sync shipped.

## Where to work in this repo

| File | Review and change points |
| --- | --- |
| Media Downloader/index.html | Top bar, homeTab, hubNav, hubContent, hubGrid, hubDialog and hubForm. Retain unique IDs, screen-reader names and toolbar routes. Add a real task-only date field separate from the service datetime-local input. |
| Media Downloader/assets/dashboard.js | Inspect render, tasks, serviceCard, projectCards, open, edit, save and the periodic refresh. Replace the hard-coded three-row preview and whole-grid replacement where it interferes with focus. Editing currently reconstructs task objects, which could drop new metadata. Sorting a display list must never change which underlying item is edited or checked. |
| Media Downloader/assets/dashboard.css | Remove the equal 2 × 2 overview, viewport-height row growth and redundant navigation treatment. Scope new composition rules to the planner. Remove dead rules instead of stacking more overrides. |
| Media Downloader/assets/interface.css | Keep the shared type, color, focus, spacing, control and panel styles. Review .page, #workspace, .topbar and compact breakpoints. Use the same Appearance variables as the other tools. |
| Media Downloader/assets/interface.js and tools.js | Keep tab(), page entrance, keyboard focus, active download/caption recovery, file drop, pager sizing and background job visibility. Check the Home entrance selectors if cards disappear. |
| Media Downloader/server.py | dashboard(change), DASHBOARD_LOCK, dashboard.json, authenticated /dashboard and /dashboard/destination. Preserve revision conflict rejection, atomic saves, validation, request size and item limits. If adding assets, register them in ASSET_TYPES. |
| Media Downloader/App.swift and build_app.py | Check the real minimum size, native shell, file handling, packaged resources and updater. Change only where required. Do not rename the installed bundle, change its identity, replace the updater or require reinstalling. |
| Media Downloader/test_dashboard.py and related tests | Extend coverage. Keep old planner data readable and history/preferences isolated. Test actual UI behavior as well as server logic. |

Do not sort and then use a display index to edit the original array. Use stable identities or a safe original-item mapping. If IDs are added, migrate old records without duplication or data loss. Avoid re-rendering the entire list every minute. Render untrusted task names as text. Keep local date edits independent of service checklists. Preserve Settings, history, downloads, captions, FFmpeg and Premiere handoff behavior.

## Verification and delivery

- Inspect at the minimum size, normal size, wide/short, maximized, full screen and during continuous resizing. Include 760 × 620, 900 × 650, 1024 × 700, 1200 × 820, 1440 × 900, 1920 × 1080, and an ultrawide example. Distinguish window frame size from usable web content. Check each transition one pixel above and below where practical.
- Exercise 0, 1, 3, 12 and 100+ tasks, long titles and projects, repeated titles, all completed, all overdue, only undated, mixed sources, no service, long service names, offline, sync failure, and an active background job. Verify the first action and View all remain fully visible, no partial row or orphan header, no horizontal overflow and no inaccessible controls. Check that wider and taller windows reveal more useful work.
- Test the real order, timezone boundaries, leap dates, old records, save/reload, stale revisions, malformed dates, recurring refresh, deduplication, source isolation and reopen. Verify keyboard access, focus after save, tab switching and theme changes. Run existing applicable release checks and add focused tests. Use synthetic data only.
- Follow CLAUDE.md and the repository's platform rules. On the Windows development machine use supported tests and the existing Windows Preview if useful. Keep preview data fake and clearly separate. Do not attempt to launch the Mac app on Windows. If you cannot check real WKWebView sizing, provide a short Mac checklist under docs/claude-prompts/ using the repository's mac-check naming convention. State exactly what still needs verification. Do not claim a browser mock proves the Mac build.
- Implement and test the work. Commit an app changelog entry and use the normal app release script per the repo. Choose the next available version after checking main. This is an app change, not a Premiere panel release. Preserve LF line endings. Do not bump a panel version or publish a release for this brief alone.
- Report the version and commit, what changed on the first screen, tested window sizes, pass/fail results, whether real Chaser/Slack assignments were verified, any remaining Mac checks, and whether the user can press Update. If the external integration is pending, say so plainly.

**Final visual test:** Open the app with a busy list. The first overdue task, its due state and the action to take should be obvious before the viewer reads a greeting, explores navigation or scans decorative panels.
