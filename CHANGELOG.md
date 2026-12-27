# Changes

## 0.2.0 · 2026-12-27

- Adds a configurable Pages integration, short-lived marketing journeys and a campaign link builder.
- Adds a separate loopback release cache with streaming verification, ranges, download accounting, storage and egress limits.
- Adds Downloads, GitHub snapshots, CostWire estimates, weekly summaries, delivery alerts and an offline synthetic preview.
- Schema 6 adds aggregate tables. Back up and run the explicit upgrade. Recovery to 0.1.1 needs a pre-upgrade backup. No delivery worker starts with the usual dashboard command.

## 0.1.1 · 2026-12-26

Web-Stats 0.1.1 brings the tested 0.1.0-rc.8 application to the release line with a matching source archive, Linux AMD64 image, API documentation and signed checksums.

- Connect multiple websites with the browser tracker, approved Nginx access logs or both. Group known routes while masking variable paths.
- Inspect live traffic, traffic sources, approximate countries, devices, browser errors, server response times and web vitals.
- Configure goals, funnels, an independent uptime observer, notifications, build detection and weekly reports. Compare periods and deployments only where source coverage supports them.
- Match closed CostWire allocations to visitor-day estimates and converted visits. Incomplete and overlapping allocations remain unavailable.

### Upgrading to 0.1.1

The database remains on schema 5 and the report API remains on schema 1. Existing 0.1.0-rc.8 installations can retain their accounts, collection policies, scripts and monitors. Back up first and follow [the upgrade guide](docs/OPERATIONS.md#backup-upgrade-and-recovery). Optional data sources and external monitors require configuration. The source and container do not include an IP database, credentials or site-specific settings.

## 0.1.0-rc.8 · Pre-release

- Group routes and record selected actions without transmitting variable URL segments, form contents or link destinations.
- Attribute error and latency samples to a website, route and client. Add local IPv4 and IPv6 country lookup.
- Verify closed days using scheduled evidence, retain weekly reports and observe build fingerprints for deployment comparisons.
- Add a write-only external observer, incident transitions and daily CostWire sync with per-converted-visit estimates.
- Cache up to six report scopes and discard them on database changes. Schema 5 remains compatible. Existing installations retain their collection policies until configured.

## 0.1.0-rc.7 · Pre-release

- Allow selected SPA paths to wait for rendered content before recording a pageview. Redirects through loading screens can now resolve to one counted view without delaying unrelated sites.

## 0.1.0-rc.6 · Pre-release

- Keep inherited file descriptors open when a rotated access log replaces a shorter file. Replay the replacement with the existing duplicate checks.

- Switch between server logs and browser activity on dual-source sites, with matching live results and exports.
- See the last browser view and the latest check result by site. Missing checks remain unavailable.
- Support operator-managed tags, opt-in and route controls, and isolated checks for designated targets.

## 0.1.0-rc.5 · Pre-release

- Open log-only workspaces with multiple websites on a combined overview. Inspect request volume, server errors and traffic by site. Counts-only sites keep their HTTP data visible even without audience metrics.
- Reduce report processing overhead and skip historical queries when opening live traffic or settings.
- Inspect readiness, recent report timings and application errors in **Settings → Web-Stats health**. Only the owner can read these measurements.
- Allow one trusted HTTPS parent for embedded installations. Embedding stays disabled by default.

## 0.1.0-rc.4 · Pre-release

- Discover virtual hosts from Nginx configuration, review candidate sites in Settings and connect multiple hosts at once. Inventory changes cannot silently redirect existing sites to different logs.
- Recognize dedicated combined, redacted, extended and anonymous access formats. Anonymous sites show request counts only. Shared or unsupported logs stay unconnected.
- Run a separate importer with named read-only log descriptors on Linux. The dashboard can remain isolated from server logs. Restoring a backup removes automatic log bindings and preserves observations.

## 0.1.0-rc.3 · Pre-release

- Support installation under a reverse proxy directory and optional systemd socket activation. Dashboard resources, exports and tracker submissions stay under their configured path.
- Start the service and get an owner code with `docker compose run --rm --build setup`. Running it again preserves an existing account.
- Enter a domain to start with the browser script and counts-only privacy. Expand Collection before connecting to include access logs or estimate visits.
- Copy the tracking script and watch pageviews, logged requests and uptime results arrive independently. A local script carries a warning about its loopback address.
- Owners can enable, pause and resume HTTPS checks in Setup or Monitor production. File-managed checks stay under operator control. Restores preserve historical results and clear dashboard permissions for outbound checks.
- No schema change from RC2. Use a fresh build for these features. The RC2 signature and verification record apply only to the original RC2 files.

## 0.1.0-rc.2 · 2026-12-25

This candidate replaces the unsigned RC1 evaluation build. Use RC2 for new installations and recovery. Run the upgrade command before opening an older database. Schema 5 records the source of new browser identities. Earlier browser counts remain intact, but identifiers without evidence of a trusted address source are excluded from estimates, conversions and funnels.

- **Recovery changes** — Restoring a snapshot removes accounts, passwords, tokens, sessions and setup codes. Run local setup to create a new owner and explicitly grant reader access again. Restored notifications use fresh delivery IDs.
- **Reporting corrections** — Every contradicted log day loses confirmation together. Counts-only filters match individual browser events, errors and performance signals. Browser estimates require a trusted proxy. Ordinary counts continue without one.
- **Session handling** — Signing out requires a browser session. Authentication and public collection have separate rate limits. Short-lived, keyed limiter records expire even on quiet sites. Credential dialogs clear on dismissal and check authorization before displaying a new token.
- **Distribution** — The release includes a public verification key, signed checksums and separate software inventories. Verify the key through a trusted publisher channel before installing.

See [operations](docs/OPERATIONS.md) for recovery and the [verification report](docs/VALIDATION.md) for scope and limitations.

## 0.1.0-rc.1 · 2026-12-25

**Standalone release candidate for private evaluation.** Web-Stats is the fifth EffortKit product from ExtraHighEffort Labs.

### Changes since alpha.1

- Export links work with the pointer, Enter and Space. Browser tests exercise actual CSV and JSON downloads in Chromium, Firefox and WebKit.
- **Sources** now shows allowed campaigns. **Settings** lets owners confirm complete source days, reopen gaps and update goal and funnel definitions without losing earlier versions. Exports include active filters and selected definitions.
- Scheduled checks run independently of log imports. Future maintenance windows exclude planned slots from uptime and incident rules. Optional signed HTTP notifications use a persistent retry queue. The inbox and cursor-based alert API remain available without any external service.
- **Readiness** exposes missing or stale configured inputs. Operators can supply independent daily log totals for automatic reconciliation. Unconfirmed periods do not produce period comparisons.
- A short-lived report cache is scoped to the authorized site and invalidated on database commits. Snapshot and restore operations stage data before publishing verified copies to a new destination. RC1 restores cleared API tokens and sessions but retained account passwords. Use RC2 for recovery.
- CostWire imports reject incomplete dates, truncated tables, mixed allocations and invalid decimals. Per-visitor-day operating cost remains an estimate.
- The build uses a digest-pinned Node 24 image, separate dependency stage, non-root runtime, explicit source manifest, Apache-2.0 license, notices, checksums and a CycloneDX inventory.

### Upgrading

Schema 4 adds campaign labels, versioned goal and funnel definitions, maintenance windows and notification state. Back up first. Restore into a fresh directory or volume and run the upgrade command before starting the new service. The previous configuration becomes goal version 1. Historical campaign labels and unrecorded events cannot be recovered. There is no in-place downgrade. Roll back with the original package and original data. Follow [operations](docs/OPERATIONS.md).

### Scope and known limits

One local host and one SQLite database per workspace. Operator confirmation or independent daily counts are required for complete coverage. Country data requires a local source. Browser signatures and visitor-days are estimates. A single probe does not establish global uptime. Review [measurement definitions](docs/MEASUREMENTS.md), [security](SECURITY.md) and [verification](docs/VALIDATION.md) before use.

## 0.1.0-alpha.1 · 2026-12-25

First internal build with multi-site reporting, log and browser collection, role-based access, ordered funnels, browser performance, monitoring, incident history, deployment comparisons, CostWire import, the synthetic demo and schema 3.
