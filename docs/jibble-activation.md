# Jibble activation checklist

The time clock is **local only**. `Media Downloader/jibble_provider.py` holds a provider contract, the local
provider and a **disabled** Jibble adapter. The shipped app never builds a transport, stores no secret and
sends nothing to Jibble. `GET /timeclock/provider` (a read, no body) always answers Local only, and
`POST /timeclock/provider` refuses every action. Settings shows "Jibble connection · Local only" beside its title.

Tests (`test_jibble_provider.py`, `test/provider.test.html`) drive the adapter through a fake transport with
synthetic fixtures (`test/fixtures/jibble/`). They prove the requests this code would send and how it reads
replies shaped like the docs' examples. They do not prove that Jibble behaves the same way. No live call has
been made.

## What the official docs confirm

Source: <https://docs.api.jibble.io/> (a single page). Section names are quoted.

| Topic | What the docs say | Section |
| --- | --- | --- |
| Auth | OAuth 2.0 client credentials. Send `POST https://identity.prod.jibble.io/connect/token` as a form with `grant_type=client_credentials`, `client_id` and `client_secret`. The reply has `access_token`, `expires_in` (example `2147483647`), `token_type`, `organizationId` and `personId`. The organization owner creates the client ID and secret at web.jibble.io › Organization › API. | "Get Access Token" |
| Organization | `GET https://workspace.prod.jibble.io/v1/Organizations` returns settings such as `ICultureSettings/TimeZone`, `ICalculationSettings/TimeSheetTimeZone`, `ITimeTrackingSettings/AllowedDevices`, `IsActivityRequired`, `IsLocationRequired`, `IsSelfieRequired`, `VerificationMethod` and `UnusualBehaviourReaction`. | "Get Organization Info" |
| People | `GET https://workspace.prod.jibble.io/v1/People` with OData `$select`, `$filter`, `$count`, `$skip`, `$top` and `$orderBy`. | "Get Members" |
| Reading entries | `GET https://time-tracking.prod.jibble.io/v1/TimeEntries`. Filter with `belongsToDate ge/lt`, `personId eq` and `status ne 'Archived'`. Order with `$orderby=time asc`. Fields: `id`, `type` (`In`/`Out`), `time` (UTC), `localTime` (with an offset) and `belongsToDate`. | "List of raw Time Entries" |
| Pagination | `$skip`/`$top` (the example uses 100) and `$count=true` → `@odata.count`. | "List of raw Time Entries", "Get Members" |
| Writes | `POST https://time-tracking.prod.jibble.io/v1/TimeEntries` takes a client-made `id`, `personId`, `type` `In`/`Out`, `clientType` (example `Web`) and optional `activityId`, `projectId`, `locationId`, `platform{…}` and `coordinates`. It answers 200 with no body. No time field is shown. | "Clock In", "Clock In with LocationID", "Clock Out" |
| Corrections | `PATCH …/v1/TimeEntries/{id}` with `{"status": "Archived"}` deletes an entry. Another PATCH changes the activity or note. | "Delete Time Entry", "Update Time Entry" |
| Rate limits | Headers `X-Rate-Limit-Limit` (`1s`), `X-Rate-Limit-Remaining` and `X-Rate-Limit-Reset` (an instant). 429 is documented only for async exports. | "Get Total Count of People…", "Async requests" |
| Errors | "Standard HTTP response codes", with details in the body. The body format isn't specified. | "Errors" |
| Breaks | Schedules define breaks. Timesheets report break totals. `GetCurrentTotalsForScope` counts people "on a break". **No documented way to start or end a break through TimeEntries.** | "Create Schedule", "Timesheets", "Get Total Count of People…" |
| Test environment | "It is possible to test the API on the test environment". No host is given. One example reply mentions `time-attendance.test.jibble.io`. | "API Introduction", "Timesheets" |

## How each action maps (and what is off)

| App action | Jibble request | State in the adapter |
| --- | --- | --- |
| Sign in | token request above | Supported. The token is kept in memory only. |
| Current person and organization | token `personId`/`organizationId`, then `GET Organizations`, then `GET People?$filter=id eq {personId}` | Supported. `id eq` is standard OData but isn't shown in the docs. |
| Current state | `GET TimeEntries?$filter=(personId eq … and status ne 'Archived')&$orderby=time desc&$top=1` | Supported: `In` → working, `Out` → off, any other type → unknown. `time desc` isn't shown in the docs. |
| Open shift before a range | the same, plus `belongsToDate lt {start}`. If it is `In`, it is reported as `open_before`. | Supported |
| Entries for dates | `belongsToDate ge {start} and lt {end}` with `$skip`/`$top` pages, up to 50 pages | Supported |
| Clock in | POST `type: In` | Supported unless an organization rule blocks it (see below) |
| Clock out | POST `type: Out` | Supported unless selfies are required or Web clients aren't allowed |
| Start break, Resume | none documented | **Disabled** with the reason shown |
| Keep the original click time | none documented | **Disabled.** Jibble stamps the time it receives the punch. A delayed retry records the later time. |
| Confirmation | read back `GET TimeEntries?$filter=(id eq {id} and personId eq …)` | Confirmed only when the entry is found. `id eq` isn't shown in the docs. |

Before each write the adapter reads Jibble's state again. If a phone punch has moved it, nothing is sent
(conflict). A timeout or 5xx after sending counts as **uncertain**. The adapter then reconciles by id: if the
entry is found, it is confirmed. If it is absent and the state hasn't moved, it is `not_applied`, and the person
may retry with the same id or discard it. If it is absent and the state has moved, it is superseded. It never
replays a punch on its own. On a remote failure it never falls back to the local log, because `Connection` has
no access to it.

## Exact credentials and permissions still needed

1. **A Jibble API client (client ID and client secret).** The organization owner creates it at
   web.jibble.io › Organization › API. Decide **whose** client it is. The token carries one `personId`. If the
   owner's client is used for Mark's punches, confirm that it may read and write entries for Mark's `personId`.
   The docs don't say. If it may not, each person needs their own client.
2. **Role and permissions:** the role that can read the organization, read its own People record, read its
   own TimeEntries and POST In/Out. Test a member role and a manager role. Confirm 403 for anything outside
   them.
3. **Which environment:** the production hosts above, or the test environment. Its hosts must come from Jibble.

## Organization rules to read and decide

Read with the real token, then set the adapter's `settings` to match:

- `ITimeTrackingSettings/IsActivityRequired`: if true, choose `activity_id` (from "Get Activities").
- `ITimeTrackingSettings/IsLocationRequired`: if true, choose `location_id` (from "Get Locations").
- `ITimeTrackingSettings/IsSelfieRequired` and `VerificationMethod`: a selfie or face check blocks all writes
  from this app. The meaning of the other `VerificationMethod` values is unverified.
- `ITimeTrackingSettings/AllowedDevices` must include the `clientType` sent (default `Web`). Is `Web` the right
  client type for a Mac app? Is `platform{clientVersion, os, deviceModel, deviceName}` required? Both are
  unverified.
- `UnusualBehaviourReaction` (example `Flag`), `IsOfflineAllowed`, `AutomaticOut*`, `RoundClockTimes` and the
  schedule's break rules: check whether a desktop punch gets flagged, rounded or auto-closed.
- `ICalculationSettings/TimeSheetTimeZone` vs the person's `timeZone` (the Timesheets reply has one per
  person). Which zone does `belongsToDate` follow for an overnight shift?

## Controlled live checks (one test person, outside working hours, then archive the test entries)

1. Sign in. Record `personId`, `organizationId` and `expires_in`, then compare them with Jibble's web app.
2. Read the organization and the person. Mark confirms the name and organization shown.
3. Read today's and this week's entries. Compare them entry by entry with Jibble's web timesheet. Repeat with
   more than 100 entries (or `$top=2`) to exercise pages.
4. Check that `id eq`, `$orderby=time desc` and `belongsToDate lt` filters are accepted.
5. Clock in from the app. Then find the entry by id, in the web app and on the phone. Note `time` against the
   click time.
6. POST the same id again and record the answer: 409, 200 or a duplicate entry. This decides whether a
   same-id retry is safe after `not_applied`.
7. Clock out from the phone while the desktop shows Working. Then clock out from the app: it must report a
   conflict and send nothing.
8. Take a break on the phone, then read entries: what `type` values appear? Until this is known, breaks stay
   disabled and any unknown type shows as unknown.
9. Revoke the client (401) and test a limited role (403). Record the 400 body for a missing activity and the
   429 headers if any.
10. Read `People({id})/LatestTimeEntry` once to learn its shape. It isn't used yet.
11. Archive every test entry ("Delete Time Entry").

Keep tokens, ids and replies from these checks out of the repository and out of logs. Fixtures stay synthetic.

## Engineering still to do before switching on

- **Transport:** a urllib.request transport with TLS verification and timeouts. Raise `Offline` only when
  nothing was sent, and `TimedOut` when a reply was lost.
- **Keychain bridge (not built):** the client ID and secret are typed in a native `SecureField` sheet in
  App.swift, not in the web page, and stored as a generic password in the macOS Keychain. A narrow bridge gives
  the Python provider `read`, `write` and `delete` for exactly `jibble.client_id` and `jibble.client_secret`
  (`NoSecretStore` marks the seam). They are never kept in web storage, preferences, logs, `timeclock.json`,
  fixtures or the repo. No shared secret is ever bundled. Access tokens stay in memory.
- **Routes:** setup, verify, enable writes, refresh, reconcile, retry, discard and disconnect behind
  `JIBBLE_ENABLED`, each refused while it is off. The pending uncertain punch must survive a relaunch in its own
  file. It must never live in `timeclock.json`, whose pruning could drop it.
- **Clock seam:** a remote store beside `serverStore()` in `assets/timeclock.js` that maps act() to submit.
  It shows the sync states (loading, stale, saving, confirmed, offline, expired sign-in, forbidden, missing
  fields, rate limited, uncertain), refreshes on foreground and wake, and never mixes local history with
  Jibble totals or uploads old local entries.
- **Settings controls:** setup, confirm account, enable writes (explicit), refresh and disconnect. Settings has
  no spare height at the 760 × 620 minimum window (the nav test checks this). Adding controls needs a layout
  change in `assets/interface.css`.
- **Decisions for Mark:** breaks while connected (local only, hidden, or wait for Jibble), and the wording when
  a retry records a later time than the click.

Nothing is "almost done" until the live checks above pass against Jibble itself.
