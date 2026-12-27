# Website and download analytics

Version 0.2.0 adds optional release downloads. Delivery is off unless you run its separate process. No application changes, installer callbacks, visitor accounts, advertising scripts or provider credentials are needed.

## Architecture and boundaries

The self-hosted application already has a versioned SQLite database, a scoped reader worker, publication-independent checks, incident transitions, a local CostWire importer, offline country lookups and a browser policy. Downloads uses those components and the existing site picker, dates, theme, search and access controls. Its schema 6 migration adds two tables with cascading site deletion. Only daily counts, verified release observations, service status and weekly summaries persist in these tables. The normal collector handles retention. The cache is disposable.

- The public site keeps its original GitHub links. A first-party static script sends a small allowlisted event to the new origin. It does not read form values, prompt text, clipboard contents, filenames from disk or full referrer URLs into an event.
- One optional Node process handles one website and up to 32 products. It binds only to loopback. It can write to the same private SQLite workspace as the dashboard. Both processes are inside the same trust boundary. Use a dedicated workspace and OS account for a public installation. Restrict the dashboard to the private network. Do not share the workspace with an unrelated privileged collector.
- The dashboard reads aggregate rows in its existing query-only report worker. Delivery has no owner, session, configuration, report or token routes. Do not expose the dashboard host as a public tracking endpoint.
- GitHub remains the release authority. Public release metadata is fetched at startup and hourly. There is no clone counter, package registry monitoring, application telemetry or evidence of installation. Independent measurement covers traffic through this service only.

## Trial and configuration

Run Node 24.16 or a later 24.x patch. Use the normal clean install and [operator setup](OPERATIONS.md). An existing installation needs the backed-up `upgrade` command before either process starts. A fresh demo cannot make upstream requests. To exercise the screen without starting any server, run `npm run preview:downloads -- /path/to/new-preview.html`. Open the resulting local file.

1. In the private dashboard add a Browser or Both website with its exact DNS hostname. Choose daily estimates if you want short-lived visit attribution. Counts only suppresses visitor estimates and joined conversion rates. Do not change an existing site's fixed privacy policy. Use a separate workspace if necessary.
2. Configure `/` and each product path without its trailing slash, plus `demo_engage`, `setup_copy` and `download_click` as allowed events. Set the same public campaign labels in the site and Pages profile. Do not use personal identifiers. A label must start with a letter and contain only lowercase letters, digits, underscores or hyphens. New campaign labels require an updated static script.
3. Copy [distribution.example.json](../distribution.example.json) outside the source tree. Set the website `host`, the exact HTTPS `origin` of your delivery vhost and positive byte limits. Replace the entire product list and public keys for your organization. Domains and source labels belong under `sources`, for example `{"forum":["community.example.org"]}`. The built-in map includes X, Instagram, Reddit, Discord, Hacker News, GitHub, Google, Bing, newsletter and other. Any host without a mapping becomes a coarse other referral or unknown.
4. Use a separate product ID, display name, `owner/repository`, non-overlapping page directory and a list of exact filename templates with OS labels. `{version}` substitutes the numeric tag without its leading v. The default tracks the latest stable numeric release. An exact `tag` freezes a version. Only an exact tag with `prerelease:true` can admit a prerelease. A new publisher key, prerelease, file pattern or extra asset requires review. No user-supplied upstream URL is accepted.
5. Run a single delivery process per workspace with a private, empty `release-cache` subdirectory. Use the same `WS_DATA`, `WS_ZONE` and `WS_RETENTION` as the running dashboard. The example shell below is for a separate self-hosted environment after review. Do not run delivery merely to validate the file. Delivery immediately makes public release requests.

```sh
export WS_DATA=/srv/analytics/data
export WS_DISTRIBUTION=/etc/analytics/products.json
node src/cli.mjs validate
# After approval and private dashboard setup
WS_TRUST_PROXY=1 WS_DELIVERY_PORT=4318 node src/cli.mjs deliver
```

Use `WS_TRUST_PROXY=1` only behind a local proxy that overwrites `X-Real-IP` and removes incoming forwarded headers. Use `WS_COUNTRY_DB` for the existing offline country index or `WS_COUNTRY=1` for a proxy-supplied two-letter `X-Country-Code`. Strip untrusted country headers. Country is approximate. Retain the DB-IP attribution when using that index. Without a trusted source, country is unknown. Bind the optional worker directly on a Node host. The standard Compose entrypoint starts only the private dashboard.

## Stage the website offline

```sh
node scripts/pages.mjs /etc/analytics/products.json ./site-source ./new-overlay --estimates --delivery
```

The source directory must contain a root `index.html` and one for each product. Optional `landings` adds collection pages. The generator walks each product's `demo/` directories. It writes only a new overlay, adds a deferred same-origin script, and extends the page's `connect-src` with the exact endpoint while keeping other sources. Review each CSP, any response header CSP, and the changed HTML before copying anything into a site. Keep the script behind any consent gate your site needs. The template assumes a root-hosted site. For a custom renderer use the same script and public configuration in your templates.

- Omit `--delivery` to keep clicks on GitHub. With delivery enabled, matching direct release anchors are intercepted only on an ordinary click and only after the event endpoint acknowledges it within 1.2 seconds. If the POST fails, the original GitHub URL wins. No JS, privacy opt-outs, modifiers and normal context menus keep the original destinations. Mark a link `data-ws-direct` to always bypass the relay. For eligible version-pinned product pages without a direct file link the generator adds a file picker alongside the existing GitHub release route. Release-page clicks alone have no transfer record.
- Omit `--estimates` on counts-only sites. It enables a random per-tab journey with a fixed 30-minute validity, subject to the site's server-side privacy setting. Never place a shared secret, visitor name or account ID in the configuration. A fresh opaque file ticket is independent of the tab ID. Only the file ticket appears in a delivery URL. Disable access logs, query capture and request tracing at every proxy. Tickets must not be forwarded to GitHub.
- `#demo`, `.demo`, `#interactive`, `[data-ws-demo]` and pages in a demo directory support a first trusted interaction per document. A script may mark a successful setup copy by setting `data-copied` on `[data-ws-copy]`. The Labs setup widget already emits that success marker. Failed copy attempts and manual selections have no copy count.
- Use **Downloads → Campaign link** to select an approved product or home page, source, medium and campaign. For example, `?utm_source=reddit&utm_medium=organic&utm_campaign=launch`. Inbound arbitrary paths, query values and unknown campaign names stay out of storage. Existing script and delivery tags should not both emit pageviews on the same pages.
- Normal Pages and Events also receive allowed views and actions. No permanent visitor key is attached. The general daily visitor report can therefore flag identity gaps. Use the dedicated Downloads funnel for this short-lived attribution model.

## Public routing and cache

Allow exactly `POST /events` and `GET` or `HEAD /files/{product}/{tag}/{filename}`. The separate `GET /readyz` returns 204 only with a fresh, successful discovery and otherwise 503. Keep that check private. Use HTTPS, an exact Host, a small request-body limit, connection and request limits, and no credentials, cookies or raw logs. This location fragment is illustrative. Use a dedicated server block with a certificate and deny other routes. The proxy must preserve Range and If-Range, stop upstream on disconnect, and avoid file buffering and transformations.

```nginx
location ~ ^/(events|files/[a-z0-9_-]+/[A-Za-z0-9_.+-]+/[A-Za-z0-9_.+-]+)$ {
    access_log off;
    client_max_body_size 2k;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For "";
    proxy_set_header X-Country-Code "";
    proxy_set_header Authorization "";
    proxy_set_header Cookie "";
    proxy_http_version 1.1;
    proxy_buffering off;
    proxy_max_temp_file_size 0;
    proxy_ignore_client_abort off;
    proxy_cache off;
    gzip off;
    proxy_pass http://127.0.0.1:4318;
}
location / { return 404; }
```

Review error logging separately. Some proxy errors include full URLs. The app accepts browser POSTs only from the configured HTTPS site, as `text/plain` JSON up to 2 KiB. Origin checks do not authenticate people. Public events, purpose headers, referrers and user agents can be spoofed. A process-local rate limit of 360 requests per address per minute complements edge controls.

Discovery uses the [GitHub release API](https://docs.github.com/en/rest/releases/releases) and [release asset metadata](https://docs.github.com/en/rest/releases/assets). It accepts only uploaded files with canonical URLs, a known size and at least one SHA-256 proof. It matches the API digest, GNU-style SHA256SUMS or SHA256SUMS.txt and per-file .sha256 when present. `manifest` and `sidecars:true` make them mandatory. All supplied values must agree. A checksum from the same origin detects corruption but cannot independently establish publisher identity.

- `publicKey` requires a pinned EC key and DER ECDSA/SHA-256 signature on the exact manifest bytes. `minisign` pins the 42-byte minisign public packet in base64 for Tauri signatures. Node verifies Ed25519 over the BLAKE2b prehash or, for the legacy form up to 64 MiB, the raw file. The signed comment must identify the approved filename. Missing required signatures, unsupported known signature forms and failed checks block that product. Confirm the supplied example keys through an independent channel before first production use. No public key is downloaded as its own trust anchor.
- Stage one bounded stream at a time, then publish an immutable digest-named blob by rename. Recheck cached bytes at discovery, and file identity, size and change stamps on the open handle before each response. Keep the cache private and writable only to the worker account. Matching checksum and signature assets are reused in a bounded process cache. Publisher proof files never become public relay targets.
- The sample allows 2 GiB of cached files, 512 MiB per file, eight active file responses, 48 hours of idle retention and 1 TB of file bodies per calendar month. Least recently used, unleased blobs are removed under pressure. Active leases are protected. Stale entries, missing catalog entries, saturation or insufficient remaining byte budget can redirect to the exact approved GitHub URL. A checksum/signature failure gives 503. The page's independent GitHub links remain available. Review the release before bypassing a verification incident.
- `HEAD` sends metadata only. Single byte ranges, open-ended and suffix ranges are supported. An outdated If-Range validator triggers a full response. Invalid or multiple ranges return 416. GitHub-delivered bodies are outside the local ledger.

## Read the report

**Completed** counts a file once after successful server-side completion of its byte range union. Adjacent or overlapping intervals are merged. An interrupted connection records a failed response and socket bytes, never a completion by itself. A later successful request must cover the remaining gap. A retry is a repeated full request or a repeated starting offset. A resume continues an incomplete transfer at a new offset. Repeated successful responses add bandwidth. A completion is assigned to the logical start day. Physical requests and bytes use their request day. Completion rate divides completed logical transfers by logical starts. Invalid ranges and pre-transfer failures affect request failures independently.

These are server-side observations. Buffering, disconnect timing, proxy behavior and OS write queues can hide loss. The service cannot know whether a file was saved, launched or installed. Bandwidth counts payload submitted to the socket and excludes headers, TLS, inbound cache fills, upstream redirects and provider charges. A process crash may lose in-flight accounting. Set an independent provider limit if a hard billing ceiling is essential.

**Estimated unique downloads** collapse completed files per product and temporary visit or network group. Journey matching uses a random tab ID. Direct requests without a valid ticket can use a process-keyed digest of address, agent and purpose in memory only, on sites with estimates enabled. No address, user agent, digest, URL or ticket persists in distribution tables. Joins expire after 30 minutes and disappear on restart. The tab marker is replaced on expiry or lost with the tab. Shared devices can merge and new tabs or restarts can split. Counts-only mode can merge retries carrying the same anonymous file ticket, while independent untagged requests remain separate. No unique estimate is shown for that mode.

**Conversion** follows one product view, an observed download click and a matching completed delivery within the window, once per product journey. The first landing page is retained as a category. The conversion is assigned to the visit's day. Discoveries with no matching click never enter the numerator. Demo and copy counts are optional actions. Missing JS, privacy controls and cross-tab navigation can lower observed conversion. Organic and paid are explicit UTM medium evidence. Unlabeled referrals are not silently counted as organic. Unknown remains visible. Use the Download type breakdown to examine known automation. `X-WebStats-Purpose` can declare `new`, `update`, `ci`, `internal` or `agent` in controlled download requests. No extra application calls are required. A generic browser alone does not indicate a new user. Known crawler and command-line signatures are suspicions. A setup copy cannot establish an agent-assisted installation.

**Comparisons** use the equal preceding window. The delivery worker writes five-minute heartbeats. Incomplete or open days suppress trend comparisons and estimated cost. Heartbeats indicate service sampling, not complete Internet coverage. Inspect a bar or table row to narrow the period and choose a dimension to drill down. The GitHub table uses cumulative counters and boundary differences only for a matching asset with both samples and no counter reversal. Sampling timestamps and changing releases limit the comparison. Upstream requests can include CI, direct users and the cache itself. Never sum the two sources or subtract them to estimate adoption.

**CostWire** uses [closed net project allocations](OPERATIONS.md#automation) already imported for the selected website. Allocate only the agreed distribution share of shared costs. The site estimate divides the entire matched allocation by completed logical downloads using integer nanounits. Unmatched dates, currencies, partial ranges, filters or no completions leave it unavailable. Use the provider invoice to reconcile the estimate.

**Automation** runs every minute in delivery mode. The latest closed Monday–Sunday report is stored locally and up to 12 weeks are shown subject to retention. It records missing days. The existing incident inbox and optional signed notification pipeline receive opening and recovery transitions for at least 20% failed requests with ten requests today, a spike of at least 50 completions above three times the prior fully sampled seven-day average, 80% monthly usage or failed/stale release checks. No notification destination is enabled by this feature. Monitor process absence independently. A stopped worker cannot alert on itself.

## Deployment and recovery plan

1. Obtain approval for the reviewed source, artifact digest, operator identities, public origin, certificates, exact files and keys, network rules, storage, bandwidth budget, monitoring and backup destination. Review the site overlay as a separate change. Do not change DNS or a live anchor while preparing a candidate.
2. In a disposable Linux environment verify the exact candidate, container if selected, account isolation, upgrade and restore. Use a fresh private workspace on the VPS with its own Node 24 runtime and unprivileged service. Start with one vCPU, a 512 MiB delivery memory budget plus separate dashboard headroom, a 2 GiB cache and at least 5 GiB free for cache, database and temporary growth. These are planning values. Check real resource and network headroom before deployment. Back up SQLite online, configuration, private proxy files and service definitions. Keep the previous release and a tested restore path.
3. Keep the private snapshot dashboard, its collector, proxy, firewall, monitoring targets, integrity baselines, logs, KamolOS contract and existing integrations untouched. Do not add this site to its required coverage set. On a shared host apply the existing identity, maintenance lock, backup and exact integrity approval gates to any authorized host change. Validate routing before reload. Never broadly acknowledge unrelated drift.
4. After authorization, start the isolated service with a test product. Check a cold cache, signed assets, reload, range resume, an interrupted transfer, active leases, quota fallback and private readiness. Monitor CPU, memory, disk, exit rate, failure rate, stale discovery, cache growth, body bytes and any impact on existing readiness. A public GitHub fetch can affect upstream counters. Record internal tests explicitly.
5. Separately approve an analytics-only Pages patch first. Check all routes and opt-outs. After another review enable one low-volume direct asset and keep its GitHub fallback. Verify the exact hash, range response, dashboard and campaign funnel. Expand to the other approved products only if healthy. Validate next-day billing and the first closed weekly report.
6. Roll back website routing first by restoring the saved Pages revision. Keep the relay briefly for outstanding retries, then remove only the new routes and stop the new service. Preserve post-change data and the cache for investigation. If the app must revert, restore the pre-upgrade snapshot into a new workspace using the matching version, reauthorize accounts and compare integrity, site counts and sample reports. Do not downgrade an in-place SQLite file. Verify private monitoring and all prior integrations independently.
