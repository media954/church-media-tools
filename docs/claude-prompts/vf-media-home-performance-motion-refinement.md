# VF Media — Home, Performance & Motion Refinement

Claude, implement this in `media954/church-media-tools` on `main`. Start by reviewing the latest application, repository instructions, recent changes and release workflow. This brief was prepared against 1.34.0 (`5bd2c27`). Recheck current HEAD before editing. Preserve unrelated work and never force-push.

## Reproduce and measure first

Home is reported completely blank. My Tasks feels broken and slow. Navigation feels stiffer than earlier builds, and the active underline disappears on Home. Prioritize Home. Reproduce in the running macOS app and capture evidence before changing the code. Compare with an earlier smooth build if available.

Trace these paths under `Media Downloader/`. Treat them as investigation leads until verified.

- In `assets/dashboard.js`, trace startup, data restoration, queue derivation, dispatch into `renderHome`, grouped rows, Upcoming and `chaserActions`. Check for exceptions after clearing the grid, missing nodes and empty groups. Determine whether content is absent or rendered but invisible.
- In `assets/dashboard.css` and `assets/interface.css`, inspect computed visibility, opacity, dimensions, clipping, stacking and transition cleanup at launch and on return to Home.
- In `assets/interface.js`, trace `go()`, `tab()`, navigation cancellation, shared planner destinations, active state and indicator geometry. Check what happens when another selection arrives mid-transition.
- In `Chaser.swift`, follow restore, refresh, busy handling, mutations and callbacks through the web bridge. Check whether a refresh blocks or drops a user action. Inspect relevant callers and existing storage before adding state.

Measure time to first visible Home content, first usable task list, request counts per launch and revisit, and main-thread work during refresh and switching. Separate network latency from bridge, DOM, layout and paint costs. Use comparable before/after runs and keep private task data and credentials out of logs.

## 1. Restore Home first

- Render a stable workspace immediately on launch and every return. Show the latest valid data immediately while refreshing in the background. Keep the Chaser list primary, the compact Upcoming summary secondary and View All linked to My Tasks.
- Show the user's open overdue tasks first, followed by today's tasks, using existing local date semantics. Keep future and undated work accessible in My Tasks. Preserve Upcoming counts and existing links. Keep eligible actions including Acknowledge, Approve and Complete available according to permissions.
- With no cached data, show an immediate loading state. Distinguish a successful empty response from nothing due today, all work completed and an unavailable source. Offer an appropriate action in each case. On failure retain usable prior data with a discreet status and retry. Without data, show a recoverable error. Never leave an empty surface or indefinite spinner.
- Fix the failing path and add regression coverage for the trigger. A fallback alone is insufficient.

## 2. Make My Tasks responsive

- Reuse valid account-scoped task data across Home and My Tasks. Restore previously loaded tasks on warm launch using existing safe storage where possible. Invalidate on account change or disconnect. Keep existing sources, filters and future work intact.
- Refresh asynchronously. Coalesce redundant in-flight reads across startup, navigation and manual refresh. Prevent stale replies from undoing newer edits or resurrecting completed tasks. Allow explicit retry after failure.
- Preserve scroll anchor, focus, filters and selection during updates. Update only changed rows and dependent summaries where practical. Avoid tearing down the whole view, repeated sorting or forced layout on unrelated state changes. Eliminate freezing, flicker and loading-related layout shifts.
- Give immediate feedback for task actions, prevent duplicate submissions and keep unrelated rows interactive. Reconcile success, failure and unconfirmed outcomes with Chaser. Never silently discard an action or report an unconfirmed change as saved.

## 3. Refine motion across every tab

Aim for one continuous, premium macOS workspace with understated movement. Use a consistent transition system. Start around **160–220 ms** for navigation and tune against actual testing. Pair small directional movement with opacity, natural easing and gentle deceleration. Coordinate hover, selection and indicator feedback. Avoid bounce, exaggerated travel and artificial waits.

- Update selection promptly. On rapid switches, continue smoothly from the current visual state toward the latest destination. Cancel obsolete callbacks. Never queue a chain of animations, expose a blank frame or leave hidden controls interactive.
- Prefer transform and opacity where appropriate. Avoid repeated layout reads and writes, expensive per-frame calculations and unnecessary rendering. Target smooth motion at 60 Hz and 120 Hz. Fix stalls at their source. Never lengthen animations to hide latency.
- Respect macOS Reduce Motion, including preference changes. Remove directional travel and use instant or minimal feedback while preserving clear selection.

## 4. Keep the Home underline visible

Drive the indicator from the active destination independently of hover. Include Home on initial load, direct navigation and return. Animate between actual destination bounds and keep the indicator aligned after resize, fullscreen entry and exit, and rapid interruption. Preserve clicking the active destination to return Home. Clicking Home while already there must keep Home selected. Verify pointer exit cannot clear the underline.

## Design and scope

Keep VF Media's current layout, typography, colour palette and minimal professional styling. Avoid new panels, gradients and rounded containers. Leave Calendar's layout, data and behaviour alone. Apply shared navigation improvements at its boundary only. Preserve all integrations, existing functionality, accessibility and keyboard navigation.

## Verification in the built application

Run relevant automated checks and add focused tests for the causes found. Build and exercise the actual app in **compact and fullscreen** modes. Record results for each scenario.

| Scenario | Expected result |
| --- | --- |
| Cold launch, warm relaunch and repeated Home visits | Immediate useful content or explicit state, cached rows visible during refresh, no redundant requests |
| Mixed overdue, today and future tasks, future-only, completed-only and empty lists | Correct order, counts, state and View All destination |
| Slow connection, offline with and without cache, retry and reconnect | No blank screen, lost data, stale overwrite or blocked navigation |
| Filter and scroll My Tasks, then refresh and switch tabs | Stable position, focus and filters with no flicker or jumps |
| Acknowledge, approve where eligible and complete a test task during refresh | One mutation per action, correct feedback and consistent Home and My Tasks results, including failure recovery |
| Rapid tab changes, active-tab return, hover exit, resize and fullscreen toggles | Final selection wins, underline stays aligned including Home, no stuck layers |
| Reduce Motion on and off, 60 Hz and 120 Hz where available | Appropriate motion, responsive input and measured frame pacing |
| Every other tab and integration | Existing behaviour preserved, including Calendar, Downloads, History, Captions and Settings |

Use safe test records for mutations. Report unavailable hardware, accounts or scenarios as untested. Distinguish automated checks from hands-on app testing.

## Delivery

Follow the existing release workflow for building, testing, versioning and packaging. Review the diff, commit the completed implementation, push to `media954/church-media-tools` on `main` and verify the remote commit. Report confirmed root causes, changes, before/after measurements, what actually ran and passed, outstanding limitations, release status and the verified commit link.
