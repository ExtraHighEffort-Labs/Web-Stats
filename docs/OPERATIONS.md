# Running Web-Stats

Use one service instance and one local filesystem per database. Keep the data directory private to its service account. The web server, report worker and collector use separate SQLite connections in WAL mode. Do not put the database on a network share. Keep the host clock synchronized.

## Settings

An operator that supplies the script from each site's own reverse proxy can list those exact hosts in the optional `browserHosts` array in the JSON configuration. This updates the setup instructions only. Use the same domain as the page to serve the script and the relative collection path. Permit only the fixed site ID, pass the actual Origin and privacy headers, strip credentials and keep management routes private.

For checks performed in a separate network boundary, an operator can mark an explicit probe in the sources file with `"externalProbe": true`. The built-in worker skips that target. An operator-supplied runner must call `checkSites(store, sources, Date.now(), transport, {external:true})` on schedule. It receives only the designated file targets. The transport must enforce a fixed destination list, verify TLS and return the status code and elapsed milliseconds as `{code, ms}`. Missing results leave gaps and fail readiness. Dashboard checks cannot enable external targets.

For a fresh Docker installation use `docker compose run --rm --build setup`. This starts the service and waits for its health check. A short-lived container shares the data volume, has no network and prints the dashboard address and first owner code to the terminal with Docker log storage disabled. Avoid recording terminal output. To replace an expired code before creating an account, run `docker compose run --rm setup`. Older codes expire immediately on replacement. An existing owner is unaffected.

| Variable | Default | Meaning |
| --- | --- | --- |
| `WS_DATA` | `data` | Persistent private directory. The container uses `/data`. |
| `WS_ZONE` | UTC on creation | IANA calendar zone. Fixed for the life of a database. |
| `WS_RETENTION` | 90 | Retain observations and checks for 7–730 days. The normal collector runs a retention pass at startup and hourly. |
| `WS_PORT` | 4317 | Node listener. Keep the Compose service port unchanged unless you adjust the mapping too. |
| `WS_BIND` | 127.0.0.1 | Use the default on a local host. The container listens on its network interface and publishes to host loopback. |
| `WS_SOCKET_ACTIVATION` | 0 | On Linux, set 1 to use one socket passed by systemd on file descriptor 3. Startup fails if the manager did not supply it. Leave disabled for TCP and Docker. |
| `WS_ORIGIN` | http://127.0.0.1:4317 | Exact dashboard origin without path or trailing slash. HTTPS is required beyond loopback. |
| `WS_FRAME_ORIGIN` | unset | Optional single trusted HTTPS parent for dashboard embedding. Requires HTTPS on Web-Stats. Use a portal on the same site as the dashboard for strict session cookies. No wildcards, paths or trailing slash. All other responses continue to deny framing. |
| `WS_CONFIG` | unset | Absolute path to the operator's JSON source file. Read at startup. |
| `WS_LOG_DIR` | `logs` | Directory of dedicated logs. The container uses `/logs`. |
| `WS_TRUST_PROXY` | 0 | Browser visitor estimates require 1 and a controlled reverse proxy that overwrites X-Real-IP with a valid client address and blocks direct access. Otherwise the browser collector counts observations without visitor identifiers. Log-only estimates use addresses from the dedicated input. |
| `WS_COUNTRY` | 0 | With the trusted proxy option, accept an uppercase two-letter X-Country-Code supplied by that proxy. |
| `WS_WEBHOOK_SECRET_FILE` | unset | Path to a dedicated secret file, only needed when a notification URL is configured. |
| `WS_DEMO` | 0 | 1 selects the isolated synthetic store for all commands. |

### HTTPS and source boundaries

The dashboard also supports a directory such as `/analytics/` on a trusted private origin. Redirect the bare directory to its trailing-slash form. Strip that prefix before forwarding to Web-Stats and rewrite the session cookie path to the directory. Keep `WS_ORIGIN` as the scheme and host only. Use that same prefix on API calls. The generated snippet and tracker resolve against the dashboard and script directories respectively. Applications sharing an origin must trust each other. Use a dedicated origin when that is not appropriate.

For example, set `WS_ORIGIN=https://stats.example.com` in the Compose project's local `.env` file. Apply the environment with `docker compose up -d --build` using any existing overrides. Open the dashboard over HTTPS before copying the script. Under the default loopback origin the button says **Copy local script**. That version only works on the device running Web-Stats.

Register the exact hostname that serves the final page, including any `www` prefix. Serve `/tracker.js` and `/collect/<site-id>` at the configured analytics origin. If the tracked site uses a Content Security Policy, allow that origin for scripts and connections. A visit can be missing because of consent, DNT, GPC, blockers or a domain mismatch. Keep those choices intact while diagnosing collection.

Terminate TLS at your reverse proxy. Forward the configured Host exactly, including any nonstandard port. Remove client-supplied forwarding and country headers. Derive the client address and any country code locally. Keep the dashboard private to your operators. For a public browser collector, expose only the tracker and collection paths, disable request body logging, omit identifying fields in access logs and enforce a request limit at the proxy. The public collection route accepts untrusted observations. It does not authenticate a person.

A machine running only a dashboard can have no external network access. A scheduled HTTPS probe requires DNS and network access to the configured site. Enabling a probe can create log entries on that site. Do not enable one without authorization. Exclude unrelated domains and monitoring traffic from your input log where appropriate.

## Discover Nginx websites

Discovery is opt-in. The operator supplies the output of `nginx -T` to an offline parser. It reads the effective HTTP virtual hosts, included files, logging directives and supported formats. It never executes Nginx or opens a log selected by a browser. Only the reduced inventory is saved. Never save or send the raw configuration dump. It can contain credentials.

In Bash, start in the package directory with Node installed. The account running the scanner needs permission to inspect the Nginx configuration. Use a private inventory directory readable by the service. Replace `/var/log/nginx` with the actual log root used by the virtual hosts.

```bash
set -eo pipefail
umask 077
mkdir -p nginx-inventory
tmp=$(mktemp nginx-inventory/.scan.XXXXXX)
trap 'rm -f "$tmp"' EXIT
sudo nginx -T | node src/cli.mjs discover-nginx /var/log/nginx > "$tmp"
mv "$tmp" nginx-inventory/sites.json
```

Run the scan after configuration changes or schedule it with a host timer. Set `WS_NGINX_CATALOG` to the absolute path of this JSON file and `WS_LOG_DIR` to a dedicated directory of approved read-only log files with the same basenames. Ensure the runtime user can read both the directory and files after rotation. In Docker, make these available to UID 1000 using a specific group or ACL, then run `docker compose -f compose.yaml -f compose.nginx.yaml up --build -d`. Mount only the selected files in `./logs`. A directory mount for the inventory lets the service see atomic replacements.

Open **Settings → Discover sites** as the owner. Review and select the domains, choose the privacy mode and connect them. New domains remain unselected until approved. On the host, an alternative is `node src/cli.mjs connect-nginx daily shop.example app.example` with the same environment and data directory. Replace `daily` with `counts` to disable visitor identifiers. The explicit `--all` in place of hostnames enrolls all available new domains, including any test or private domains in the inventory. Review the inventory before using it.

The scanner requires an unambiguous association with one log. A mixed log without a hostname cannot be attributed reliably. Give each host a dedicated file and scan again. A changed mapping, missing log, expired inventory or new file permission requirement stops that input. Check **Setup** for the last observed request and **Settings** for the import state. Connection alone does not attest historical coverage. After restore, review and reconnect sources before resuming imports.

The parser recognizes Nginx combined and compatible redacted layouts, a method-first format with timestamp, duration, address and agent, and two anonymous ISO timestamp formats. Anonymous records supply requests, HTTP status and timing, with no visitor estimates. Wildcard hosts, redirect-only aliases and catch-all servers are skipped. Arbitrary maps and conditional destinations are not inferred. A conditional log may use a simple default-off `map $server_name` with one literal host set to 1.

For an isolated Linux importer, set `WS_NGINX_EXTERNAL=1` on the dashboard and run `node src/cli.mjs collect-nginx --inherited` on a timer with the same database and inventory. Pass only read-only descriptors using systemd `OpenFile=/var/log/nginx/shop.log:shop.log:read-only` and a separate `OpenFile=/var/log/nginx/shop.log.1:shop.log.1:read-only,graceful` for the first rotation. The descriptor names are the exact basenames. Refresh in less than 90 seconds, account for your rotation policy and restrict the importer to local files with no network. Keep the log directory inaccessible to the dashboard. The default collector uses regular read-only files and numeric rotations, including gzip files.

## Read-only collection

For manual configuration, create the website before configuring its source. One file must belong to one site. Manual import expects the Nginx combined format below. Supply a sanitized path and a referrer origin when possible. The optional suffixes give response time in seconds and an uppercase ISO country code.

```text
192.0.2.8 - - [18/Nov/2026:14:10:00 +0000] "GET /docs HTTP/1.1" 200 1240 "https://search.example/" "Mozilla/5.0 Chrome/130" rt=0.124 cc=GB
```

For a manual import, use the numeric website ID in Settings.

```sh
node src/cli.mjs import 1 ./logs/shop.example.log
```

For periodic import, copy [the example](../collector.example.json) to `collector.json`, keep only the sources you control and create `logs/`. Each entry may specify a log, a probe, or both. The base filename and numeric rotations such as `.1` and `.2.gz` are accepted. File names cannot contain directories. Do not mount a directory containing unrelated logs. The service user needs read permission. Use a dedicated group or ACL. Avoid granting world read access.

For Node, set `WS_CONFIG` to the absolute JSON path and run `node src/cli.mjs validate` before startup. For Docker, use the additional Compose file every time you recreate the service.

```sh
docker compose -f compose.yaml -f compose.sources.yaml up --build -d
```

The worker checks for changes every ten seconds after each cycle. It reads committed bytes to verify the prefix before accepting appended records and skips unchanged file identities while running. A partial final line waits for the newline. Indexed records and the input offset commit in batches. Gzip input waits for decompression to succeed before committing. Keep files below 4 GiB expanded and compressed rotations below 250,000 accepted records each. Preserve the old file until its final import succeeds. Inspect per-site status and rejected lines before confirming coverage. A log import does not establish that a site was fully observed.

### Coverage and time

After verifying the collector, sync pipeline, accepted and rejected counts and full calendar coverage yourself, attest one closed source day with `node src/cli.mjs seal 1 YYYY-MM-DD logs` or the [coverage API](API.md). Browser and log coverage are independent. A browser seal describes collection availability, not universal reach. Never attest an outage, unverified gap or missing rotation. Today is partial. Identity and comparisons use the workspace calendar. Changes to source configuration require an operator restart. Changes to the method of measurement deserve a new site history.

#### Daily log reconciliation

Owners can use **Settings → Coverage** to confirm or reopen an individual source day. Reopening a day places a hold that automated counts and ingest credentials cannot lift. An owner or filesystem operator can confirm the day again. Confirmation means the source was operating through the entire local day. Only confirm after independent review.

For opt-in automated reconciliation, add `"dailyCounts": true` alongside the site's `log`. Have the upstream logging pipeline publish a file beside that log, named `shop.example.log.coverage.json` for `shop.example.log`. Write a temporary file and rename it atomically after rotation and verification.

```json
{"complete":true,"days":[{"day":"2026-11-18","requests":8231}]}
```

Produce the total independently from the dedicated source, including every status and traffic class. Only include verified closed days in the workspace zone. Keep the file to at most 90 distinct retained days and 16 KiB. The collector needs an active base log and no rejected or unfinished lines. A matching total can confirm that source. This cannot detect offsetting missing and duplicate requests. All contradicted confirmations are withdrawn in the same pass, even if the independent count file is the only readable input. An unavailable log cannot produce new confirmations. A late row reopens its day. Resolve all mismatches before automatic confirmation resumes. Browser coverage still requires explicit evidence. Never derive it from log activity.

### Optional checks

No collector file is needed for dashboard checks. Sign in as the owner and choose a single website. Open **Settings → Setup** or **Monitor → Monitor production → Uptime checks**. Use **Check settings** to select the path and interval before the first activation. Click **Enable checks** to authorize outbound requests from this host. The service picks up changes without a restart. Only enable monitoring on sites you control.

Pausing stops new requests. A check already in flight may finish, but its result is discarded. Missed slots leave gaps, and the original path and schedule are retained on resume. Configuring a probe in the operator file takes precedence and retires that site's dashboard setting. Removing the file entry leaves the dashboard check off. After restoring a backup, review and enable dashboard checks again. Keep external configuration disconnected during recovery.

The setup window checks the local database every four seconds while visible. A recent arrival means an observation in the last five minutes. A successful request and a recorded HTTP failure both prove the check ran. Only 2xx and 3xx are successes. An unresolvable or nonpublic target has no measurement. A pause, an old sample or an unavailable check never confirms current availability.

A probe is a path on the registered host. For example, `{"host":"shop.example","probe":"/health","seconds":60}` performs an HTTPS HEAD request on port 443, with no redirects, using a public IPv4 address. Supported intervals are 30–3,600 seconds. A schedule is fixed once started. A different interval requires a separate history. Probe failures and missing checks are different. The same-host probe cannot observe loss of its own machine. Network policy must restrict outbound access independently.

Checks run independently of log parsing. Open **Monitor production → Probe schedule & maintenance** to inspect the latest result and schedule exclusions in UTC. Checks inside the interval continue to be recorded. They cannot start or recover incidents. Windows must be scheduled before the first affected slot. The API returns the number of excluded slots separately.

Use `/healthz` for the service process and database, and `/readyz` for collection readiness. The latter expects the report worker, mapped sources, fresh log scans within 90 seconds and a recent probe result within two intervals. A missing or failed source check gives HTTP 503. A target returning a recorded 5xx is successful collection of a failed probe. Readiness does not certify historical coverage.

### Optional signed notifications

In-app alerts and the [pull API](API.md) work without external services. To forward **all workspace sites** to an endpoint you control, specify `"webhook":"https://alerts.example/web-stats"` at the top level of your local collector configuration. Supply a separate random secret of 32–256 bytes via `WS_WEBHOOK_SECRET_FILE`. Restrict that file to the service account. In Compose, use a local override with a read-only secret mount and a matching container path. Never include a token in a URL. Leave the webhook field absent to disable forwarding. Demo mode has no delivery worker.

Validate the `X-Web-Stats-Signature` header as `sha256=` followed by the lowercase hexadecimal HMAC-SHA256 of `X-Web-Stats-Time`, a single dot and the exact UTF-8 body, keyed by the shared secret. The timestamp is Unix milliseconds. Verify in constant time using a maintained library, check clock skew and deduplicate by `Idempotency-Key`. The JSON contains schema 1, a stable ID, transition sequence, incident ID, site host, kind, phase and event time. Acknowledge accepted events with a 2xx response. The sender requires a public IPv4 HTTPS target on port 443 and follows no redirects.

Delivery is at least once during retries. The worker tries up to eight times with exponential backoff starting at 30 seconds. A retry keeps the same ID. Inspect pending and failed totals in Settings. Use the pull API to reconcile any gap. New destinations start with future transitions only. Restore drops pending notifications and rotates the delivery generation. Retries keep their ID but new alerts in the restored history cannot reuse the prior IDs. Keep configuration disabled during recovery.

## Backup, upgrade and recovery

Web-Stats 0.2.0 uses schema 6. Back up first using your current release, then run the explicit upgrade command on schemas 3, 4 or 5. Schema 5 gains aggregate download reports. To revert, use the old executable with a fresh restore of the old backup. Unverified browser identifiers from earlier versions are excluded from analytics. Historical observations and log-based estimates remain available. The migration keeps the existing goal and funnel as version 1. Earlier campaign labels cannot be inferred. Backups and restores use a private staging file and publish by hard link within the target directory. Use a local filesystem that supports hard links and reserve space for a full second copy.

1. Store backups outside the data volume. Run `node src/cli.mjs backup /private/new-copy.sqlite`. The destination must be new. The online backup uses the SQLite snapshot API and checks integrity and foreign keys. Protect the backup like the database, including the identity secret and password hashes.
2. For Compose, create the backup under `/data` with `docker compose exec web-stats node src/cli.mjs backup /data/backup.sqlite`, then copy it out with `docker compose cp web-stats:/data/backup.sqlite ./private-copy.sqlite`. Use unique names on every run. Keep operator configuration and secrets in a separate protected backup.
3. Stop the old instance. Keep its package and data directory unchanged. Restore into a **new directory** by setting `WS_DATA` and running `node src/cli.mjs restore /private/new-copy.sqlite`. When using Compose, use a new project and named volume, mount the backup read-only and run the same CLI command inside a one-off service before starting it.
4. Run `node src/cli.mjs upgrade` with the new package and restored directory. The command takes another snapshot before applying migrations. A newer schema refuses to open with older code. Compare the printed counts. A restore clears every owner and reader account, session, API token and setup code. Run `node src/cli.mjs setup` on the restored workspace and create a new owner with a fresh password. Review the current authorization list separately before granting readers and tokens again. A normal in-place upgrade retains the current accounts.
5. Start on a private test port with collection disabled. Verify `/healthz`, sign-in, clock, scope, the first and last day, an export against the original and coverage before re-enabling jobs. To roll back, stop the new service and start the previous package with the matching old database. A rollback to a snapshot loses any later records unless original inputs are available for replay.
6. Use `docker compose down` with the same project and override files to stop the service and preserve its volume. Retire data separately only after backups are verified. The demo uses `demo.sqlite`, while normal collection uses `web-stats.sqlite`. To start a fresh demo or retire an old one, use a new data directory and archive the previous demo store.

## Upgrading from the alpha with Compose

Start in the new release directory with a fresh project name and the source image you built, or add the image override from the [installation guide](../README.md). Keep the original project stopped and its volume intact. Store the verified SQLite copy in a private directory. The service runs as UID 1000 and needs read-only access to the copy. Match the original timezone, retention and demo settings. Leave sources and webhook delivery disabled until verification is complete.

```sh
docker compose -p stats-recovered build
docker compose -p stats-recovered run --rm --no-deps -v /private/new-copy.sqlite:/restore.sqlite:ro web-stats node src/cli.mjs restore /restore.sqlite
docker compose -p stats-recovered run --rm --no-deps web-stats node src/cli.mjs upgrade
docker compose -p stats-recovered up -d --wait
docker compose -p stats-recovered exec web-stats node src/cli.mjs setup
```

Use an unused project name. Use the new setup code to secure the owner account before granting access. Never point the old version at the upgraded volume. Compare a report and check the access list before switching any traffic. Stop the recovered project if a rollback is needed. Restart the original project with its original image and volume.

## Retiring a website

Stop the service and remove the website from the collector configuration and tracker installations. For permanent erasure from the workspace, the filesystem operator can run `node src/cli.mjs erase-site SITE_ID EXACT_HOSTNAME`. Check both values independently. This irreversible command removes the website, its history, access grants, collectors' checkpoints and associated alerts from that database. The owner account remains. Starting a new website creates a new ID. Replaying its old logs will import the data again. Separate backups, exports, snapshots and upstream logs have their own retention policies. SQLite deletion cannot guarantee physical media erasure.

## Recovery of access

An operator with filesystem authority can pipe a new password from a protected source into `node src/cli.mjs reset-password`. Never put it in shell history. This resets the owner password and revokes all sessions and API tokens. For a first installation where the setup code expired, rerun `npm run setup`. Do not share setup command output or screenshots containing credentials.

## Automation

These options are disabled by default. Use a separate data directory for synthetic tests. Only the operator should have permission to run the local CLI against a live data volume.

### Route and event policy

Choose **Configure** in Settings. Start with explicit, public route templates. Enable discovery to keep only a known section and a single `:id` marker for any nonempty suffix. Unrecognized paths collapse to `(other)`. A source that already redacts paths cannot reveal them later. Replace the tracker snippet after changing the settings, including tags managed by a reverse proxy.

For an automatic action, add its name to both **Allowed events** and **Automatic actions**. Select one as the conversion event. `contact_click` records phone and email links, `outbound_click` records links to another host, `form_submit` records a submission attempt and `article_open` records a detail route under articles, news, posts or blog. `visible_30s` fires once per document after 30 uninterrupted visible seconds. `app_open` needs the optional rendered-content wait selector and a matching wait path. Keep sensitive pages excluded. The tracker does not inspect text, form fields or destination addresses for reporting. An HTTP success, a click and a completed sale are different outcomes.

### Local country index

Download a current [DB-IP Country Lite CSV](https://db-ip.com/db/download/ip-to-country-lite) directly from the publisher. Compare the uncompressed CSV with the checksum for the same edition and keep it outside the application checkout. For example, on the host with Python 3.10 or newer, run

```sh
python3 scripts/country.py countries.csv.gz country.bin "$CSV_SHA1"
```

Mount the resulting file read-only, for example `./country.bin:/geo/country.bin:ro` under the web service. Set `WS_COUNTRY_DB=/geo/country.bin` on the service and on any separate importer. Restart after replacing the index. Refresh monthly and verify each edition. No addresses are transmitted to the database publisher. Enable trusted proxy mode only when the ingress overwrites address headers and direct clients cannot reach that listener. Counts-only sources and local addresses do not use this lookup. A configured country header takes precedence. Do not backfill old facts with guesses.

[IP Geolocation by DB-IP](https://db-ip.com/) is available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The converter repacks country ranges as a binary index. Keep the source link and license attribution in derived displays. Geography reflects an approximate network location.

### Confirmation and reports

Set `WS_AUTOMATION=1` on the web service and separately scheduled importers. Use a local calendar with stable time zone settings. For automatic log coverage keep the current and immediately previous plain file readable through reconciliation. Import frequently enough to cover every five-minute interval. In the first 15 minutes after midnight the previous day stays open. A separate pass counts timestamps in both files and compares them with stored requests. Rejections, gaps, a missing active file, unparseable records and disagreements prevent confirmation. Environments with more complex rotations should supply independent `dailyCounts` files instead. New log rows invalidate prior confirmation. Owner holds are never cleared by automation.

Browser confirmation needs an independent check in every 15-minute interval plus a receiver heartbeat in every five-minute interval and an actual likely-browser view that day. Check the expected HTML tag, script content, consent policy, CSP and opt-out endpoint with a monitor user agent. Submit successes and failures, including outages, using the evidence command below. This verifies sampled availability, never the fraction of all people tracked. A missing interval remains unconfirmed. Use the existing manual verification workflow for independently proven history. Complete adjacent windows unlock comparisons for compatible audiences. Unusual volume requires at least three confirmed matching weekdays and a baseline of at least 100 requests.

After the first hour of Monday the service creates per-site snapshots of the previous Monday through Sunday, including coverage labels. An offline service can catch up later in the same week. Open **Monitor production → Weekly reports**. Reports stay in the database, follow fact retention and show up to 12 recent snapshots. A stored snapshot records what was available at generation time. Select the corresponding dates for a fresh export.

### Trusted local evidence

Pipe one JSON object per call to `node src/cli.mjs evidence` with the same data directory and zone. Supply Unix milliseconds within a minute of collection. Browser and build input examples, with `at` replaced by the actual sample time, follow.

```json
{"kind":"browser","site":1,"at":1795989600000,"ok":true}
```

```json
{"kind":"build","site":1,"at":1795989600000,"digest":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}
```

Hash a trusted deployment pointer, version file or immutable container ID with SHA-256. Sample every five minutes. Never hash volatile pages or user content. A first sample establishes a baseline. Two equal changed samples one minute to one hour apart record the first observation. Equal before and after windows exclude overlapping deployments and require coverage for each metric. A shared backend marker describes that backend, even if only one component changed.

For CostWire, use a local read-only projects report producer, a UTC database and closed single-day net reports. Supply `kind` as `costs`, `day` as an ISO date, `mapping` as an object such as `{"1":["store production","store.example"]}` and `report` as the original projects JSON object. Use exact lower-case project aliases. Exclude shared services and staging. Refresh recent closed days to pick up revisions. Any repeated alias across the map is refused. Multiple matches, mixed units, report warnings, incomplete periods and unassigned days cannot supply ratios. Reprocessing a day only replaces its automatic allocation. Manual allocations are protected. Keep permissions and provider credentials in CostWire.

### Independent observer

On a separate host, generate 32 random bytes, encode as unpadded base64url and store the 43-character credential in that host's secret manager. Hash the encoded string without a newline using SHA-256. Give the dashboard host only the hexadecimal digest. Run `node src/cli.mjs observer SHA256 1 2` to authorize site IDs 1 and 2, replacing SHA256 with that digest. Repeating registration rotates the grant. Run `node src/cli.mjs observer off` to revoke. Recovery clears the grant.

Create a local JSON file on the observer such as

```json
{"origin":"https://stats.example","targets":[{"id":1,"host":"shop.example","path":"/"}]}
```

Once per minute pipe the credential from the secret manager into `node scripts/observer.mjs targets.json`. Use a trusted fixed list and synchronized clocks. The observer never fetches targets from a remote server. Only HTTPS HEAD requests go to websites. The bearer goes only to the configured dashboard origin. No redirects are followed. The local result includes delivery status. Protect it and limit retention. The dashboard reports the last hour separately from local checks. Three consecutive failures open an incident and two successes recover it. Missing responses from the observer become stale, never inferred downtime. An unavailable dashboard cannot dispatch an alert until connectivity returns. Use an independent delivery path if that failure mode must also page someone.

## Optional distribution process

Read [the distribution guide](DISTRIBUTION.md) before enabling a public origin. The delivery process, its local storage, independent health check and anonymous file routes are separate from the private dashboard listener.
