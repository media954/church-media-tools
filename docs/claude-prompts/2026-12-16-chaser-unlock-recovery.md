# VF Media | Recover Chaser automatically after unlock

Claude, implement this regression fix on current main. Read AGENTS.md and docs/VF-MEDIA-ROADMAP.md first. Preserve the quiet Keychain restore work in 1.39.1 and key parsing and authentication handling in 1.39.2.

Mark left VF Media connected, locked his Mac, and returned to “Chaser tasks unavailable” with a Connect Chaser button. The error groups locks and updates together and asks him to reopen the app. A routine lock must recover by itself. A real permission change after an update may require approval.

## Expected behavior

- Trace the saved-key read through refresh, error handling and rendering on Home and My Tasks. Identify what leaves the error stuck. Fix the state transition as well as the message.
- Treat temporarily inaccessible Keychain data as recoverable. Preserve the saved item, account association and existing task data. Keep background access silent. Never weaken Keychain protections, persist a plaintext fallback or log credentials.
- Retry silently on unlock, with wake and app activation as appropriate fallbacks. Cover an unlock while the app stays frontmost and a wake that precedes unlock. Coalesce overlapping triggers and use bounded backoff for delayed Keychain availability. Prevent stale failures from overwriting success or a pending retry from undoing a deliberate disconnect.
- Refresh both views and clear transient errors automatically. No restart, tab switch, key paste or Connect Chaser click should be necessary after ordinary unlock. Never replay task mutations.
- Distinguish missing credentials, confirmed authentication rejection, network failures and persistent permission problems. Offer an explicit permission retry when needed after an update. Avoid guessing the cause from a single failed silent read.

## Verification and handoff

Add deterministic tests with synthetic credentials for temporary denial followed by success, repeated lifecycle events, disconnect during retry, persistent denial, missing key and invalid credentials. Run relevant Swift, UI and build checks. On Mac, test repeated lock/unlock and sleep/wake across a scheduled refresh, with the app both foregrounded and backgrounded. Confirm tasks repopulate without prompts. Check actual update permission recovery separately.

Follow repository release rules. Record the cause, checks run, remaining Mac verification and next owner in the roadmap. Keep private data out of GitHub. Push finished changes to main without force and verify the remote commit.
