# Claude implementation prompt: make importing captions produce visible, editable text

Read [the December 9 host traces and retry reproduction](2026-12-09-caption-placement-evidence.md) first. Work from the latest default branch. Deliver a working path starting in the panel the editor actually installs. Their final deliverable is an individually editable Premiere text graphic for each cue, timed on a normal video track. Caption tracks are an acceptable intermediate step. Track creation and graphic conversion must have separate success criteria.

## 1. Fix what the CCX offers on this host

Trace canCaptionTrack, currentLook, render and the Add handler in Premiere Importer/plugin/main.js. In UXP the output selector is hidden and currentLook forces graphics; the real subtitle-track host call is CEP-only. With the shipped Gold template that combination deterministically inserts, fails to set words, then removes the clip. Repeating the same operation with an SRT is already covered by the logs.

Before another timeline write, present an actionable route appropriate to the installed panel. Prefer a supported UXP-native placement route only if a real host test demonstrates it. Otherwise let the CCX prepare a grouped SRT using the existing planner and toSrt, reveal the exact file and explain how to place it on the active sequence. Or offer a direct handoff to install/open the matching CEP panel that already calls host.jsx. Surface the actual package name and menu location. Preserve the selected source, grouping and placement where supported. Never claim the CEP ZIP is installed by opening the CCX, or treat opening a JSX in its default application as executing it inside Premiere.

## 2. Complete the CEP route, including clean retry

In host.jsx MT.captionTrack, split writing the SRT, acquiring its project item, and creating a track on the intended sequence into distinct operations. Verify file write/close and import success. Reuse a matching source item by identity/path. A matching name only identifies a candidate. It cannot prove a track exists. Pass the expected sequence identifier from main.js and reject a mismatch immediately before placement. Deduplicate against verified target sequence placement where the host supports it. Where inspection is unavailable, identify the uncertainty and offer an explicit rebuild. Recover from a failed createCaptionTrack using the existing source. Remove the instruction to delete a potentially shared project item. Preserve unrelated media, selections and tracks. Retain BOM/CRLF handling, Desktop destination and Documents fallback.

## 3. Finish the native graphic workflow

Use a disposable timeline with two distinctive cues. Create the timed track first. Apply a compatible Premiere Track Style, then upgrade only the newly created cues via Premiere's caption-to-graphic command. Implement a supported automatic conversion if the target host exposes one. Otherwise guide the editor through the exact remaining selection and menu action from the panel with “Ready to convert”. Validate the result with the Type tool, change wording/font/fill and trim one clip. Save/reopen and repeat. If proposing a script bridge, prove the specific call can do this on the shipped host; the existing CEP script already proves a script can run but does not solve native graphic text writing.

## 4. Honour the styling and timing choices

White is single-word. Gold uses the chosen grouping and black backdrop. Sky Blue and Soft Coral should be independently selectable fills. Ship compatible styles or identify the exact manual Properties step. SRT has no equivalent for these visual choices. Keep preview, action label and completion text accurate for each route. On playhead placement use exactly one offset. For the SRT fallback state where to drop it so the offset is applied once. Check cue-only, word-timed, 59.94 fps, nonzero playhead and a sequence with a nonzero display start.

## 5. Regression tests before packaging

- Add a test using the real host.jsx against a mock where importFiles succeeds and createCaptionTrack fails once. Retry should create one track. Separately test an unrelated same-name item, deleted track, genuine duplicate, and a sequence switch between preflight and Add.
- Exercise the fresh CCX and CEP ZIP via their normal picker and Add buttons. Use a two-cue file, then a 21-cue synthetic fixture. Confirm visible words, timing, chosen style, unchanged surrounding clips and editability after reopening. Confirm any manual conversion steps on the host version used. A DOM mock or direct host-function call covers only part of this.
- Preserve the scrubbed last-import and test reports, include backend, actual output type, track and committed cue count, and show the failing stage beside Add. Keep logs free of transcript text and private paths.
- Update Media Downloader/assets/tools.js at the file handoff and the top of docs/premiere-styled-captions.md with the package/host matrix and the shortest verified workflow. Build versioned artifacts, verify embedded code and manifests, run existing tests and record exact host evidence. Claude can test on Windows. Leave hands-on Mac checks for the local editor and report them as pending.

For future repair handoffs, commit a dated Markdown prompt in this directory covering the observed failure, relevant source, proposed fix, regression cases and release criteria. Link evidence files when they help reproduce the issue.