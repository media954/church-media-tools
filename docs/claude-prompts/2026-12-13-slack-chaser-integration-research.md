# Slack and Chaser on Home: research (nothing built yet)

What it would take to show work from Chaser and Slack in Home's "My work". Research only. No code has changed
for this. `Media Downloader/work_sources.py` is already the place it plugs in: it can normalise and de-duplicate
records, and today `remote_items()` returns nothing.

## Recommendation

1. **Chaser first, through its public API, with a personal API key.** It's the simplest real source and it
   already answers "what's assigned to me".
2. **Slack second, and only if Chaser leaves a gap.** Chaser tasks already *are* Slack messages turned into
   tasks, with a link back to the message. A separate Slack source would mostly add noise: mentions aren't
   assignments.
3. **Read-only to begin with.** Ticking a Chaser task off from Home (`tasks.complete`) can come later, once
   reading works.

## Chaser

Source: the API reference at trychaser.com/api (read 2026-12-13).

- **Auth:** `Authorization: Bearer <api key>`. The person makes the key on the **Connect** page of their
  Chaser dashboard. No OAuth app or redirect URL is needed. The key is per person, so "me" is the key's owner.
- **Base:** `https://api.trychaser.com/v2/{method}`, Slack-style: `{"ok": true, ...}` or
  `{"ok": false, "error": "..."}`.
- **Read my work:** `GET tasks.list?assigned_to_me=true&limit=50`. Open tasks are the default; use
  `include_completed=true` with `completed_after=<7 days ago>` to show recently finished ones. Paging is by
  cursor (`response_metadata.next_cursor`; an empty string means the last page).
- **Useful fields:** `id`, `summary`, `due_date` + `due_time` + `timezone_id`, `is_overdue`, `status_label`,
  `assignees[]` (Slack ID, email, and each person's own `completed_at`), `channel.name`, `tags`, and `link` (the
  Slack message).
- **Per-person completion is real.** Each assignee has their own `completed_at`, and `tasks.complete` only
  marks the key owner's part. That's what `work_sources.py` says it needs before remote rows can be ticked off.
- **Limits:** 300 requests a minute per person. Polling every few minutes is far below that.
- **Webhooks** (`task_created`, `task_updated`, `task_deleted`) need a public HTTPS URL, and the app only runs on
  127.0.0.1. Skip them and poll.
- **MCP** (trychaser.com/mcp) is for AI tools like Claude or ChatGPT. Connecting it in Claude doesn't let this
  app in, so the app should use the API key.

### How it would fit

- **Mapping in `normalize()`:**
  - `id` → `chaser:<id>`
  - `summary` → title
  - `due_date` → due
  - `channel.name` → project (or a "Chaser" label)
  - `link` → open-in-Slack button
  - Done means this person's own `assignees[].completed_at`, not the whole task's `completed_at`.
- **Who "me" is:** a call to `tasks.list?assigned_to_me=true` already filters on the server. Keep the
  `normalize()` check by Slack user ID as a second guard. Read the ID once from any task where the key owner
  is an assignee, or ask for it in Settings.
- **Where the key lives:** the macOS Keychain, through `security add-generic-password` /
  `find-generic-password` from server.py. It never goes in `dashboard.json`, the web page or the logs, as
  `work_sources.py` already requires.
- **Where you enter it:** in Settings, a "Connect Chaser" row with a field to paste the key and a Test button
  (one `tasks.list?limit=1` call). After that it shows "Connected · N tasks" or the error string in plain words.
  Typing the key in is the user's job.
- **Refresh:** fetch when Home opens and every 5 minutes while it's showing. Keep the last good list, so going
  offline shows "Last updated 10:42" and not an empty list.
- **Tests:** feed `normalize()` and `merge()` recorded, made-up `tasks.list` responses: multi-assignee tasks,
  ones done by someone else, overdue ones, and ones with no due date. Never use a real workspace in the repo,
  because it's public.

## Slack

- **Saved items ("Later") have no API for reading them,** and Slack has retired stars. So "things I saved in
  Slack" can't be read reliably.
- **Reminders:** `reminders.list` with a *user* token (`reminders:read`) still exists, but Slack has been
  cutting it back. Check it's still there before building on it.
- **A user token** needs a Slack app (made at api.slack.com/apps) installed to the workspace. OAuth then needs a
  redirect URL. A desktop app would need a localhost redirect, if Slack allows one, or a small hosted page.
  Workspace admins may have to approve the app. That's a lot of setup for one person.
- **What it adds next to Chaser:** a "mentions I haven't answered" list (`search.messages` with `search:read`).
  That's an inbox, not work assigned to you, so it would be its own small panel, not mixed into My work.

**Verdict:** skip Slack as a source for now. Chaser covers the "assigned to me in Slack" case, links back to
the message, and is far easier to connect.

## Open questions for the user before building

1. Does the team use Chaser for everything assigned in Slack, or are some tasks only Slack messages or
   reminders?
2. Is it OK to paste a Chaser API key into the app once (it's kept in the Mac's Keychain)?
3. Should finishing a task on Home also finish it in Chaser, or should Home only show them?
