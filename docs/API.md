# Web-Stats API

The [OpenAPI 3.1 description](openapi.json) covers the management and reporting surface. The existing website report retains schema 1. Use the origin configured for the installation. Keep tokens in a secret store. Keep personal data out of domains, route labels, query strings and event names.

## Check dashboard health

An owner session can read `GET /api/v1/diagnostics`. The response includes `started`, `at`, `ready`, the number of Web-Stats HTTP 5xx responses since startup (`failures`) and the most recent failure time (`lastFailure`). Timestamps use Unix milliseconds. Readiness includes the report worker and configured data sources.

`reports` holds the sample count, p50, p95 and the count of reads taking at least 500 ms (`slow`) across the last 128 completed report calculations, including exports and cache hits. Timings include queueing and the permission recheck, excluding serialization, network and rendering. Percentiles are null before the first sample. The same duration appears in the `Server-Timing` response header. This process-local buffer resets on restart and contains no URLs, site names or user identifiers.

## Read a report

Reports, live traffic and exports accept an optional `audience=browser` or `audience=logs`. This narrows the selected sites to those with that source. On dual-source sites it selects either pageviews from the tracker or qualifying document requests. The two are never added together. The origin totals remain unfiltered for the included sites. Without this parameter the default for a dual-source site is browser measurements. The sites endpoint includes `browserAt` for the last browser view and `browserProxy` for an operator-managed tag.

Each `sites[]` row includes `origin` with site-wide `requests`, `bots` and `errors` (5xx), or null without log evidence or confirmed coverage. These counters ignore audience filters. The daily `previous.traffic` series is present only for comparable reports. CSV exports include the per-site HTTP counters for log-enabled reports.

The owner issues a token in **Settings → Access → Manage**. Choose **read** for a single website. The following Node 24 example expects the local endpoint and an already supplied environment variable.

```js
const base = 'http://127.0.0.1:4317'
const headers = {Authorization: 'Bearer ' + process.env.WS_READ_TOKEN}
async function read(path) {
  const r = await fetch(base + '/api/v1/' + path, {headers, redirect: 'error'})
  if (!r.ok) throw Error('Web-Stats HTTP ' + r.status)
  return r.json()
}
const {sites} = await read('sites')
const data = await read('report?site=' + sites[0].id)
console.log(data.dates, data.measurement, data.stats)
```

Use HTTPS beyond loopback. Never expose a token to a browser tracker. An owner has a local session with full workspace access. A reader or read token can only read the assigned site, including its reports, costs and alerts. An ingest token can only post events, deployments and coverage for its assigned site. Supply `Authorization: Bearer <token>` without a session cookie for server integrations. The owner can revoke credentials at any time.

## GET requests

| Path | Input and result |
| --- | --- |
| `/healthz` | Public service check, `{"ok":true}`. Check collection health separately. |
| `/readyz` | Public readiness flag. Returns 503 if the report worker or a configured source is unavailable, stale or degraded. A measured outage can coexist with healthy collection. |
| `/api/status` | Public flags `setup` and `synthetic`. |
| `/api/v1/sites` | Authorized site IDs, domain, measurement settings, rules, latest input, last import and probe status. Also returns role, zone, today, synthetic flag and `browserAddress`. The latter indicates a configured trusted source or synthetic input. A missing or invalid individual address still suppresses estimates. |
| `/api/v1/live` | Optional `site`. Observed views in the last five minutes, optional distinct signature estimate and up to 16 recent sanitized observations with age in seconds. |
| `/api/v1/report` | Report options below. Returns JSON. |
| `/api/v1/export` | Same options plus `format=json` or `format=csv`. Attachment. JSON includes the full report. CSV has labeled sections for daily metrics, groups, requests, events, monitoring and costs. |
| `/api/v1/alerts` | Optional `site` and integer `after` cursor. Up to 100 opened and recovered transitions in insertion order. Save `next` only after processing. Use one cursor per database and scope. Reconcile with open incidents after downtime, retention or restoring a snapshot. |
| `/api/v1/access` | Owner only. Lists reader and token metadata. Secrets are never returned by this call. |

### Report options

Use `site=all` or a numeric site ID. Omitting the site selects all permitted sites. A site reader can never extend that scope. `from` and `to` are inclusive YYYY-MM-DD calendar dates in the installation zone. The API defaults to the 30 days ending yesterday. Request 1–90 days ending no later than today.

Optional exact-match filters are `path`, `src`, `campaign`, `country`, `device` and `browser`. Use labels returned by `groups` and combine them with URLSearchParams. Filters are ANDed. Counts-only views, events, exceptions and vitals use their own dimensions. Grouped visits use the entry view. Origin requests, probe checks, incidents and deployment results remain site-wide. Sessionless authenticated events are omitted from filtered results. Set `deployment` to a marker ID from `monitoring.releases` and `window` to 1 or 3 elapsed days on each side. The default is the latest release in the report. For a single site, pass `definition` equal to a saved version number from `sites[].definitions`. By default the report chooses the version active at the end of the period, or the initial version for imported earlier history. Both periods use that definition. JSON includes `measurement.definitions` and `measurement.appliedFilters`. CSV includes definition and filter sections.

- `schema` is 1. `generatedAt` is Unix milliseconds. `synthetic` identifies demo data. `zone` and `dates` explain the calendar. `measurement` describes audience source, classifier, grouping unit, coverage and comparison eligibility.
- `stats` contains estimated visitor-days in `visitors`, `visits`, `views`, goal sessions in `goals`, `rate` as a percentage and browser exceptions in `errors`. `timeline` holds daily metrics. `previous` is null if the comparison is ineligible. `sites` gives the per-site audience summary.
- `groups` contains ranked rows. Interpret the ranking column `visits` according to `measurement.breakdownUnit`. On counts-only sites it contains views. `traffic` and `bots` describe origin requests. `events`, `funnel`, `exceptions`, `codes` and `routes` are ordered label/count pairs.
- `measures` reports counts and percentiles. `monitoring` includes probe schedules, latest checks, daily summaries, up to 100 overlapping incidents and 100 deployment markers per site, current incidents and a release comparison when available. `cost` contains decimal strings or an unavailability reason.
- See [measurement definitions](MEASUREMENTS.md) for exclusions and precision. Treat a partial report as incomplete and retain `null` values when importing. Never replace them with zeros.

## Submitting events

Create a separate **ingest** token. The following server-side example submits an allowed event. Generate the ID once and reuse the same ID for retries of that event. Use a fresh ID for the next occurrence.

```js
const event = {site: 1, id: crypto.randomUUID(), kind: 'event', name: 'signup', at: new Date().toISOString()}
const response = await fetch('http://127.0.0.1:4317/api/v1/events', {
  method: 'POST', redirect: 'error',
  headers: {'Authorization': 'Bearer ' + process.env.WS_INGEST_TOKEN, 'Content-Type': 'application/json'},
  body: JSON.stringify(event)
})
if (!response.ok) throw Error('Web-Stats HTTP ' + response.status)
console.log((await response.json()).accepted)
```

### Ingest routes

All have prefix `/api/v1/`. Use POST with a JSON object. Timestamps are Unix milliseconds or ISO strings with a UTC offset. They must be within retention and no more than 30 seconds ahead of the service clock.

| Path | Body | Success |
| --- | --- | --- |
| `events` | Numeric `site`, unique `id` of 12–96 letters, digits, underscores or hyphens, `kind` equal to `event`, allowed `name`, optional `at` and `path` | 200. `accepted` is 1 for new input or 0 for replay. |
| `deployments` | `site`, `at` and `version`. Version is 1–40 letters, digits, periods, underscores or hyphens starting with a letter or digit. | 204. Same timestamp and version is idempotent. Conflicts give 409. |
| `coverage` | `site`, `day` and `source` equal to `logs` or `browser`. Only confirm closed days after verifying coverage. Optional `expected` checks the complete log row count. The owner can send `reopen: true` to withdraw confirmation. | 204. Confirming logs can evaluate incident rules. |

## Browser integration

Use the snippet generated in **Settings → Setup**. A minimal installation after any required consent looks like this.

```html
<script defer referrerpolicy="no-referrer" src="https://stats.example/tracker.js" data-site="1"
  data-routes="/,/pricing,/items/:id" data-events="signup" data-spa></script>
```

To record an allowed event, call `window.webStats?.('signup')` after the script loads. Optional attributes `data-vitals` and `data-errors` enable performance and sanitized exception reporting. `data-referrers` adds comma-separated approved hostnames. `data-campaigns` permits specific `utm_campaign` values such as `winter,launch`. The server independently checks the registered list. Update the snippet when changing the site's allowlists.

The public tracker posts a single JSON object as `text/plain` without credentials to `/collect/{site}` from the exact registered HTTPS origin. This endpoint takes no management token. It accepts view, event, error and vital signals according to the site mode and validation rules. Max 4 KiB and 600 requests per site and source address per minute. DNT or GPC opt-outs return 204 without storing the request. An HTTP 204 is not proof of a measured visitor.

## Owner and session requests

Cookie-authenticated POST requests must send the configured Origin. Use `application/json`. `/api/setup` takes a one-time `code` plus `login` and `password`. `/api/login` takes the latter two. Success sets an HttpOnly session cookie. POST `/api/logout` with the session cookie alone to revoke it. Bearer and mixed credentials cannot log out a browser session. Setup and login share 12 attempts per source address every five minutes. Names use 2–32 ASCII letters, digits, underscores or hyphens. Passwords require at least 14 characters and at most 256 UTF-8 bytes.

### Connection status

An owner session outside demo mode can call `GET /api/v1/nginx` to review the current site inventory. This returns `enabled`, a `revision` when enabled and `sites` with host, eligibility state, estimate support and existing privacy mode. It never returns filesystem paths or configuration text. `available` and `existing` can be selected. A connected site can be submitted again without duplication.

Send an authenticated `POST /api/v1/nginx` with a matching Origin, the latest `revision`, a `hosts` array of up to 50 distinct domain names and `privacy` set to `counts` or `daily`. The server resolves all logs from the operator inventory. A stale revision or unavailable selection returns 409 and leaves the whole batch unchanged. Existing sites retain their settings. New anonymous sites always use counts. A 200 response contains `connected`, the numeric IDs newly linked. Import is asynchronous. A mapping does not establish that any requests have arrived.

Use an owner session outside demo mode for `GET /api/v1/connection?site=1`. This lightweight read shares the reporting limit. It never contacts the website. `browserAt` is the latest accepted browser pageview and `logsAt` is the latest logged request, both in Unix milliseconds. Missing values are null. Compare them with `now` from the same response. `collector` describes the latest periodic log scan, when available.

`monitor` includes the source (`dashboard` or `file`), enabled flag, path, seconds, locked flag, current state and last recorded result. The possible states are `off`, `pending`, `up`, `down`, `stale` and `unavailable`. A previous result can remain in `last` after a pause or failed DNS lookup. Use `state` for current status. No setup action attests closed-day coverage.

### Owner actions

The following owner-only POST routes have prefix `/api/v1/`.

| Path | Body | Result |
| --- | --- | --- |
| `sites` | `host`, optional `mode` (logs, browser or both), `privacy` (counts or daily), configuration below | 200 with the new site. Up to 50 sites. |
| `configure` | `site` plus any of `routes`, `events`, `goal`, `funnel`, `campaigns` or `referrers` | 200 with updated site. Mode and privacy are fixed at creation. |
| `monitor` | `site`, boolean `enabled`, optional `path` and `seconds` | 200 with connection status. First enable defaults to `/` and 60 seconds for new checks. Only simple paths on the registered HTTPS domain and intervals of 30–3600 seconds are allowed. Send only `site` and `enabled` to pause or resume. File-managed checks return 409. Demo mode rejects changes. |
| `users` | `site`, `login`, `password` | 200 with reader ID. |
| `tokens` | `site`, `scope` (read or ingest), `days` (1–365) | 200 with `id` and one-time `secret`. |
| `revoke` | `type` (user or token), `id` | 204. Revoking a user removes their sessions. |
| `rules` | `site` and any of `fail` and `recover` (1–20), `slow` (10–60000 ms), `threshold` (5xx percentage greater than 0 and up to 100) | 204 |
| `maintenance` | `site`, integer `start` and `end` in UTC milliseconds. Use a future interval up to seven days long ending within a year. To cancel a future window, send `site` and `cancel` with its numeric ID from `monitoring.maintenance`. | 204 |
| `ack` | `site`, incident `id` and optional `reopen` to clear acknowledgement | 204 |
| `costwire` | `site`, exact `project`, `confirm: true` and an object `report` from a closed CostWire Projects export | 204 |

Configuration uses up to 64 lowercase route templates, 64 allowed referral domains, 32 campaign names of 1–48 lowercase letters, digits, hyphens and underscores starting with a letter, 30 allowed event names and six distinct ordered event steps. Event names start with a lowercase letter and use up to 40 lowercase letters, digits and underscores. The goal must be an allowed event or null. CostWire requires `report.report` equal to `projects`, a code, a closed `period` with `from` and `to`, `options.basis` equal to `net`, only informational notes and exactly one matching project row in the projects table with a decimal-string `net` and three-letter currency `unit`. See [the allocation rules](MEASUREMENTS.md#optional-operating-cost).

## Errors and limits

Responses use `{"error":"message"}` for application errors. Handle 400 invalid arguments, 401 missing or expired credentials, 403 forbidden, 404 missing or inaccessible site, 405 invalid method, 409 conflict, 413 oversized body, 415 invalid content type, 429 throttling and 500/503 service errors. Retry transient errors with backoff. Preserve event IDs across retries. Do not automatically retry credential issuance.

Report and export requests share 120 reads per minute per session or token. Up to 12 report jobs may be outstanding. JSON request limits are 2 KiB for setup/login, 2 MiB for CostWire and 16 KiB for other administration and ingestion calls.

## Automation and report extensions

The separate observer credential only permits `POST /api/v1/observer` with JSON `{"at":1795989600000,"samples":[{"id":1,"code":200,"ms":153}]}`. Supply a fresh Unix timestamp in milliseconds instead of the example time. Send the bearer without a cookie or Origin header. A connection failure has code zero. One batch holds at most 50 sites and 16 KiB. Replayed or out-of-order observations and repeats within 30 seconds return 409. The batch commits atomically. See [operator setup](OPERATIONS.md#independent-observer).

Site creation and configuration accept `discover` and `auto`. Automatic actions must also be allowed events. JSON report and export responses include `sections`, `problems`, `attribution` and `automation`. Investigation ranks 50 error groups and up to 12 groups per performance metric by sample count. Origin rows ignore audience filters. Automation contains current verification, observer freshness, stored weekly reports and the last cost import for authorized sites. Those operational summaries are independent of visit filters and dates. `cost.perConversion` is a decimal string or null for missing or incompatible data. Keep the [DB-IP attribution](https://db-ip.com/) when displaying country data.

## Distribution reporting

`GET /api/v1/downloads?site=1&from=2026-11-01&to=2026-11-30` uses the existing session or site read token. A maximum of 90 local calendar days and 50,000 daily cells including the preceding equal period are returned. Select one enabled website. Without a unique match the response has `available:false`. No personal or transfer IDs are returned. The [distribution guide](DISTRIBUTION.md) defines counters, coverage, cost quality, public endpoints and their separate origin.
