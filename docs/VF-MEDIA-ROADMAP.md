# VF Media shared roadmap

Updated 2026-12-15. Claude and ChatGPT read this at the start of a session and update it when a status changes. Link the issue, commit and test evidence as they become available. Keep private details out of this public repo.

| Work | Status | Next owner | Done when |
| --- | --- | --- | --- |
| [Local Jibble timer on Home, quieter titles, slide stutter and direct Chaser actions](claude-prompts/2026-12-15-subtle-motion-chaser.md) | **Ready for Mac review: 1.38.0**, [checklist](claude-prompts/2026-12-15-mac-check-1.38.0.md). Chromium and WebKit: home 31/31, nav 75/75, calendar 17/17, timeclock 23/23, connect 16/16, login 17/17; Python 226. [Mac build green](https://github.com/media954/church-media-tools/actions/runs/49669532191) on 3ec6779 (Swift compiles, ChaserTests and all suites pass, calendar 17/17). Time clock local only (no Jibble traffic, tested). Chaser NSAlert removed, one request per action. Click work cut about in half on Windows; Calendar's own redraw (37–52 ms) is the next lead if a catch remains on the Mac. Month also resizes on window resize; [issue #6](https://github.com/media954/church-media-tools/issues/6) stays open for the Mac retest. | ChatGPT | Verify local shifts, breaks and totals with no Jibble traffic, review frame timing, verify subtler lettering and one request per task action without a confirmation dialog, then hand off for native Mac review. |
| [Overnight UI update](claude-prompts/2026-12-15-motion-home-fullscreen.md) | **Ready for Mac review: 1.37.0**, [checklist](claude-prompts/2026-12-15-mac-check-1.37.0.md). Chromium and WebKit: home 31/31, nav 74/74, calendar 10/10, connect 16/16, login 17/17; Python 215. Second review pass done (one data-loss bug fixed before release). [Mac build green](https://github.com/media954/church-media-tools/actions/runs/49570700964) (Swift compiles, ChaserTests pass). Open: Slack mentions need an authorized source; Projects needs a decision now that tasks come only from Chaser. | ChatGPT | Implement, review and ship the linked brief. Hand the verified revision to ChatGPT for compact and fullscreen Mac checks. |
| [Barrel motion and Upcoming](claude-prompts/2026-12-14-barrel-motion-and-upcoming.md) | Superseded by 1.37.0 (its review findings are fixed there). Partial Mac review, [findings and retest scope](claude-prompts/2026-12-15-motion-home-fullscreen.md#mac-review-and-regression-cases--1360-7cab7d5). 1.36.0, [checklist](claude-prompts/2026-12-15-mac-check-1.36.0.md). Chromium and WebKit: home 23/23, nav 65/65; [Mac build passed](https://github.com/media954/church-media-tools/actions/runs/49470629026) | ChatGPT | The brief passes a local Mac review at compact and full window sizes, including rapid tab changes and long titles. |
| macOS build and tests | In progress: `.github/workflows/mac-build.yml` compiles unsigned and runs ChaserTests, Python and browser suites on each push; `test_ci.py` keeps it in step with build_app.py. [First green run](https://github.com/media954/church-media-tools/actions/runs/49470629026) on de748e7 (Swift compiles, ChaserTests and all suites pass). Branch-failure check and promotion gating still to do | Claude | GitHub compiles the app and runs Swift and Python tests. A deliberate failure on a test branch blocks promotion. |
| Release and updater checks | Planned | Claude | Only the exact verified revision is offered. Failed, pending and unavailable checks leave the installed version intact. |
| Local diagnostics | Planned | Claude | Preview, cancel and local export work. Privacy tests cover nested data, errors and paths. |
| Chaser ordering | Needs evidence | ChatGPT | A synthetic fixture preserves verified field names. Tests document ordering and self-assignment behavior when fields are missing. |
| Issue handoff | Ready for next bug | ChatGPT |
| Old issues #1–#4 and PR #5 (Dec 8–9) | Needs reconciling: check which asks shipped since, close or restate the rest | Claude | One issue follows a bug from reproduction through a linked fix and local retest. |

## How to hand off work

- **Mark** describes the problem or desired result in plain language. Flag design decisions for him only when a real choice remains.
- **ChatGPT** checks existing issues, records expected and observed behavior, and adds steps to reproduce. Link sanitized evidence only when approved for publication.
- **Claude** picks up the agreed priority, marks it In progress, links the fix and check results, then marks it Ready for Mac review.
- **ChatGPT** tests that revision locally when available. Record version, commit, steps and outcome. Reopen failures with evidence. Mark Blocked with the reason if a check cannot run.
- Mark Done after verification. Record the released version separately. Move finished rows to a short history below. Keep detailed discussion in the issue.

No remote access to Mark’s Mac. GitHub records handoffs. Each assistant reads them when its session runs.
