# Urgent Mac report • Navigation freezes and selection feedback • 13 December 2026

**Claude Code, investigate the navigation hang first.** Review the latest floating workspace change, find the specific cause, fix it, then refine selection feedback and motion within the current design. This is an engineering handoff from the Mac side. The current request to ChatGPT is to review and publish this document only. Claude is the intended implementer. Coordinate through this repository so two agents do not edit the interface at once.

## Evidence and scope

- The owner reports that opening History froze the app badly enough to require Force Quit. They then reported freezes going almost anywhere. Treat this as a release-blocking reliability issue across destinations, even if the History list is empty.
- They also report confusing button highlights, specifically History versus Settings. Audit the actual state after clicks, hovers, keyboard focus, animation, resize and programmatic navigation. Keep the current visual theme and refine it.
- Latest reviewed main is [1.26.0, f37bf16](https://github.com/media954/church-media-tools/commit/f37bf16cc8d99193a6eb028ae87ad5abb5bd4ac9). Compare against [1.25.0, 54fa6ca](https://github.com/media954/church-media-tools/compare/54fa6cac5614326d87e991308913a2b952541a54...f37bf16cc8d99193a6eb028ae87ad5abb5bd4ac9). Check current main and the affected build before assigning blame. The precise installed build at the time of the freeze and its cause are unconfirmed.
- Earlier Mac preview checks covered task fitting, hover, the four bottom destinations, Calendar and Escape with sample data. Those checks did **not** prove that repeated switches from Home into History or the other top-level tools were safe. This report is based on the user's experience and a source review. No trace or independently reproduced hang is attached.
- Read CLAUDE.md and the existing Mac report workflow. Respect the repo's Mac/Windows division. Preserve unrelated work and existing data. Use synthetic fixtures and keep private paths, URLs, tokens, history, projects and messages out of commits and logs.

## First investigation • hidden Home cleanup

Start here before optimizing History. This path runs when leaving Home for **any** other top-level destination.

1. In Media Downloader/assets/interface.js, tab(name) changes page visibility and selected controls. Inspect show(), the hidden class on homeTab and all the shared leave/enter hooks.
2. In Media Downloader/assets/dashboard.js around lines 633–635, a MutationObserver watches the Home element's class attribute. Whenever Home is hidden, it calls resetDock(). Trace resetDock → clearPeek → home.classList.remove('isPeeking') on that same observed element, including the case where the class is already absent.
3. Check whether WKWebView delivers a new attribute record for an equivalent class write. If it does, the cleanup can keep queueing itself before the next paint. This would explain a frozen interface across routes. **This is a hypothesis.** Confirm or eliminate it with a bounded observer counter, a next-frame heartbeat and a controlled comparison with only this observer disconnected. Test with and without a live hover preview. Avoid an unbounded logging loop that itself hangs the renderer.
4. Prefer one explicit, idempotent Home-exit hook in the existing navigation lifecycle if the evidence supports it. It should cancel pending hover timers and animation frames, clear transient transforms and preview state once, and never observe its own cleanup writes. If retaining an observer, react only to a real transition into hidden and avoid all redundant writes to its observed attribute. Do not clobber tools.js's existing vf.onTab handler.
5. Prove the fix with a regression test that fails on the previous lifecycle. Confirm that the next paint, an ordinary timer and a subsequent navigation click all run. Confirm the callback count stops growing after leaving Home. Do not treat a CSS change, a longer timeout or a passing date-sort test as proof of a freeze fix.

## Other paths to isolate

- **Distinguish a blocked renderer from a slow request.** Record route entry, first visible destination frame, request start/end, render duration and responsiveness to the next click. Use a watchdog outside the affected page for a hard stall. Identify whether the native shell, WebKit content process or Python response is stuck. Keep diagnostics small and temporary.
- **History.** In interface.js inspect refreshHistory(), renderHistory(), the History search input and Pager.render(). Both the recent list and full history are rebuilt. Test empty, typical and 200-record histories, quick typing, a delayed response, out-of-order responses and leaving before completion. In server.py the /history handler checks Path.exists() for each record before replying. Simulate an unavailable volume or slow file check. A slow history fetch must leave other tabs usable. Avoid repeated requests, stale redraws and unnecessary work on hidden pages. Preserve missing-file feedback and the actions to reload or reveal a file. Only change the backend if evidence warrants it.
- **Shared transitions.** Inspect placeGlider(), trackHeading(), settleHeading(), enterPage(), page entrance animations, cancellation and delayed completion handlers. In dashboard.js inspect open(), requestPeek(), resetDock(), fitNow(), scheduleFit() and ResizeObserver. Check for re-entrant rendering, overlapping animations, measurement/write loops and hidden elements retaining pointer interception. Verify animations cannot restore an old page state after navigation. Inspect tools.js for fileDragEnd, refreshLyrics, update checks and restored jobs. Use Reduce Motion as a diagnostic comparison, then verify both modes.
- **Recovery.** If a request fails or a preview is interrupted, keep the main toolbar interactive. Preserve active jobs, local tasks, due dates, services, history and settings. Do not ask the owner to force quit repeatedly or erase data to make the problem disappear.

## Highlight and interaction contract

The user wants a quiet professional interface and specifically called out History looking highlighted like Settings. The design interpretation below keeps utilities visually subordinate and ensures it is always clear which page is open.

| Situation | Required result |
| --- | --- |
| Download, house or Captions | Only the active center destination owns the moving pill and underline. The VF Media logo remains a shortcut without a second selected state. |
| History open | History alone gets a restrained current-page cue, such as stronger foreground text. No traveling center pill or Settings-style gear glow. Settings and all three center tabs are neutral. |
| Settings open | Settings alone has its utility cue. History is neutral. No center indicator left behind. |
| All tasks, Projects, Services or Calendar | House denotes the parent workspace. Only the opened bottom destination has the persistent local selection. On My work itself no bottom item is selected. |
| Hover or keyboard focus | A temporary lift, preview or focus ring has its own meaning. Hover never commits navigation or moves aria-current. Leaving, switching tabs, Escape and window blur clear transient state predictably. Keyboard focus stays visible. |
| Actions and form controls | New task, folder, profile, service links, dialog buttons, calendar days, appearance swatches and job controls show the correct pressed, selected, disabled or focused state locally. Never leave an unrelated toolbar button lit. |

Concrete code clue: index.html puts historyNav inside a second .tabs group in .topbar-end. updatesNav is an .icon-button. In interface.js placeGlider() currently special-cases only updates. History can therefore receive the central tab treatment and pull the glider all the way across the toolbar. Review the global .tabs button.active styles, utility selectors, hover transforms, focus rings, glow and icon animations in interface.css and dashboard.css. Restrict the glider to the actual center nav. A utility should not send a highlight sweeping across unrelated controls. Preserve accessible names, aria-current and logical keyboard navigation. Keep one source of truth for the current page.

## Preserve the owner's design direction

- Home stays a single continuous, task-first workspace with shared DM Sans typography, theme colors, subtle dividers and the house icon centered up top. No return to the boxed dashboard or large sidebar.
- Keep the floating bottom row for All tasks, Projects, Services and Calendar. Stable hit targets, gentle proximity enlargement and parallax, short hover intent, click to open, pointer exit to cancel a preview, Escape to return. Fast passes across icons must never open a view. Moving between destinations should feel like the same space.
- Prioritize responsiveness over decorative effects. Simplify movement wherever it causes jitter. Honor Reduce Motion. Preserve compact and full-screen fitting, first task emphasis, View all, calendar agenda, service checklists and project grouping. Preserve the top media tools and Update route. No new integrations, broad rewrite or unrelated Premiere work in this fix.

## Acceptance checks

1. Reproduce on the baseline with disposable data. Try cold launch → Home → History first, then Home → Download, Captions and Settings separately. Repeat after hovering each bottom destination for less and more than the preview delay, while a preview is visible, immediately after clicking it, and after Escape. Test direct routes from tools back to Home and utility-to-utility transitions.
2. Cycle Home → History → Settings → Home → Projects → Captions → Download → Calendar via Home → History at least 30 times, including rapid alternating clicks and repeated clicks on the current destination. Verify each destination visibly settles, accepts input and can be left. Check for growing listener, observer, animation and pending-request counts. Include an independent timeout so a hang fails the test instead of stalling the runner.
3. Test a warm background job and job restoration, slow History, search, a selected calendar day, open/closed dialogs and keyboard-only navigation. Escape first dismisses an open editor or preview. Verify no orphan overlay, double selection, trapped focus or duplicate request storm. Do not disrupt real work.
4. Check minimum 760 × 620, 1200 × 820, full screen, live resizing, background/foreground and Reduce Motion. Exercise two accent colors. Inspect both during a transition and after the pointer leaves. Test 0, 1 and many tasks, including long titles. Verify the bottom row and job bar do not cover View all or steal clicks.
5. Run the repository's applicable tests and add navigation-specific regression coverage. Windows preview tests and isolated JS logic checks are useful but cannot establish real Mac WebKit behavior. Supply a short Mac follow-up checklist in docs/claude-prompts/ if that environment is unavailable. Include expected outcomes and a safe way to collect a hang sample without private data. Clearly mark what still needs verification.

## Delivery

Report the first failing sequence, root cause with evidence or remaining hypotheses, minimal files changed, what fixed the hang, final selection rules, tests with results and outstanding Mac checks. Follow the existing app release workflow for a tested fix. If the freeze remains unexplained, say so and distinguish diagnostic work from a confirmed fix. Do not ship cosmetic changes as a stability fix. The handoff document itself requires no version change. Keep the owner informed when starting, when blocked and when finished.
