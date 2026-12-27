# Release verification

## 0.2.0 · 27 December 2026 UTC

The Windows evaluation uses Node 24.16.0, synthetic websites, intercepted browser origins and loopback HTTP file transfers. The 80 Node tests cover the existing features and the new release checks, concurrent ranges, interruption of a 16 MiB response, retries, opt-outs, site isolation, startup, report coverage, CostWire and schema 6. The Chromium run includes campaign links, transfer handoff, keyboard navigation, accessibility checks and a 390 px mobile viewport.

The maintainer reports both a physical phone check and a human screen reader check passed for 0.2.0. The earlier release checks below describe their respective builds. [Private reporting](https://github.com/ExtraHighEffort-Labs/Web-Stats/security/advisories/new) is enabled.

## 0.1.1 · 26 December 2026 UTC

This release promotes the application in 0.1.0-rc.8. The production code, tracker, browser assets, tests and dependency versions are unchanged. The release updates package metadata, the image tag and label, the API version and the documentation. The benchmark figures below were measured on the candidate. They are not a separate benchmark of 0.1.1.

**Manual checks · 26 December 2026.** After release, the maintainer tested v0.1.1 on a physical phone and with a screen reader. Both checks passed. These checks supplement the automated phone-sized layouts and cover the configurations tested.

Verify the signed checksum manifest before using the source or image. [GitHub private reporting](https://github.com/ExtraHighEffort-Labs/Web-Stats/security/advisories/new) is enabled. Verify the [signing fingerprint](https://extrahigheffort-labs.github.io/keys/web-stats-0.1.1.txt) before using the public key.

## 0.1.0-rc.8 · 26 December 2026 UTC

- A disposable Ubuntu environment with Node 24.22.3 passed 61 tests and the install, account, import, replay, upgrade, restore, password reset and report equivalence drill. Synthetic fixtures covered a full day, failed slots, manual holds, a DST transition, invalid observer batches and revised allocations.
- Isolated Chromium 159.0.8154.6, WebKit 27.2 and Firefox 159.0 passed the navigation, export and mobile exercises. The 17 automated axe checks per engine included daily verification, error investigation and route categories. Physical devices, Safari and human screen reader assessment remain separate checks.
- Compose 2.40.3 exercised a new owner, an existing owner, a schema 3 upgrade, restricted containers, proxy cookies, backup, recovery to a clean volume, old session rejection and original-volume restart. The AMD64 image archive reloaded under the same image ID. An npm audit and Trivy 0.77.0 with a freshly downloaded database reported no known findings in the packages they detected. Trivy could not confirm the Alpine 3.25 support lifecycle. We checked the [Alpine release list](https://alpinelinux.org/releases/) separately on December 26, 2026.
- On the synthetic six-day workload, five reports over one million facts took 1,559, 1,531, 1,435, 1,421 and 1,446 ms. Cold import took 32,194 ms and replay took 277 ms. On a separate 100,000-view loopback workload, 30 reads had a p95 of 129 ms and 60 writes a p95 of 4 ms. These are local results on an AMD Ryzen 7 7800X3D under WSL2. They are not production capacity guarantees.
- This candidate preceded the release. See the v0.1.1 section above for the current testing limits and reporting channel.

## Nginx discovery in 0.1.0-rc.4

All 45 Node tests passed on Windows and Linux with synthetic inputs. An isolated Ubuntu instance used Nginx, a private systemd socket and a separate importer with read-only file descriptors. It exercised direct and inherited access logs, anonymous request timing, a staging exclusion, redirect filtering, rotation, replay, service readiness and a separate installation and recovery drill. The browser suite passed in Chromium, WebKit and Firefox with a reverse proxy prefix. It covered owner selection, the mixed-selection checkbox, counts-only fallback and a narrow layout. The discovery dialog had no reported axe-core violations on those three runs.

These tests used a temporary host and synthetic domains. They do not establish completeness of any real website's traffic. No archived or shared access log can be attributed solely by page size, URL or user-agent similarity.

## Onboarding changes in 0.1.0-rc.3

This working tree is unreleased. The checks below use synthetic data and isolated environments. The signature, inventory and prior review of RC2 cover only the original RC2 artifacts.

- A clean source package installed offline with one runtime dependency on Windows and Node 24.16.0. All 38 Node tests passed on Windows and on Ubuntu 24.04 with Node 24.22.3. The installation, recovery, package and 100,000-observation mixed workload checks also passed.
- A disposable Ubuntu system ran the application as a dynamic systemd user with an inherited Unix socket behind nginx. A synthetic HTTPS site verified the path redirect, dashboard assets, sign-in, cookie scope, export, restart persistence, logout and continued availability of a separate root page.
- On a disposable Linux host, Docker Engine 29.10.2 and Compose 5.8.1 started a new service using the one-command setup. The code appeared in the setup output and was absent from service logs. Running setup with an existing owner preserved access. The matching local image override also worked.
- The container test exercised schema 3 upgrade, read-only log import, changing uptime settings without restarting, backup, recovery to a new volume and restarting the original. A fixture resolving to a documentation-only address produced no availability sample and failed readiness while enabled. Pausing restored readiness. Recovery left dashboard checks off. A separate TLS fixture and simulated schedules exercised actual HEAD requests, failures, cadence, gaps and late responses after pause.
- The OpenAPI 3.1 document validated with 25 paths. Owner, reader, token and origin checks cover both new endpoints. Browser views, logged requests, custom events and uptime checks were tested independently. These checks do not attest coverage of real traffic.
- Chromium 159.0.8154.6, Firefox 159.0 and WebKit 27.2 passed the browser suite on isolated Linux displays without external networking. Each engine exercised domain-only and combined-source setup, automatic updates, monitor controls, keyboard submission, narrow layouts and the clipboard success and denial paths. The clipboard was isolated from the host. Nine axe-core checks per engine reported zero violations, including both mobile setup themes. These checks do not cover a physical phone or a human screen-reader session.

## Prior candidate · 0.1.0-rc.2 · 2026-12-25

All analytics, hostnames, credentials, incidents and cost examples used for these checks were synthetic. These tests establish behavior on the specified environments. They cannot establish accuracy on a particular website, global uptime, legal compliance or production capacity.

### RC2 results

| Area | Evidence | Limits |
| --- | --- | --- |
| Service | RC2 adds nine service and measurement tests to the original 26. The test matrix covers Windows Node 24.16.0 and Linux AMD64 Node 24.24.0. | Tests use designated fixtures and loopback listeners. |
| Installation | A fresh source archive installed using only locked production dependencies from a local npm cache. Setup, health, replay, coverage, authenticated export, online backup, restore, report equality and password reset passed. | Internet is needed for the initial dependency or image download unless pre-staged. |
| Browsers | Chromium 156.0.8078.4, Firefox 159.0 and WebKit 27.2 passed the desktop and mobile interaction suite. | Windows headless engines on a hidden desktop. No claim of testing physical devices or Safari on Apple hardware. |
| Accessibility | Five axe-core 4.14.1 checks per engine reported zero violations across owner setup, light and dark Overview, Monitor and mobile Overview. Tested tab focus, menu return, chart keys, table alternatives and reduced motion. | Automated checks cover a subset of WCAG. Chromium also received a forced-colors layout check and a separate real 200% zoom check. |
| Privacy and access | Explicit sites, allowlisted campaigns and routes, unknown fields, canaries in log lines and browser signals, site roles, cookie flags, CSRF Origin checks, rate limits, scope, token expiry, password rotation and revocation. | Synthetic payload, SQLite WAL, snapshot and export checks. Proxy storage and operator logging are separate. |
| Monitoring | Real loopback TLS fixture for HEAD responses, redirect handling, timeout, signed POST retries and stable idempotency keys. Scheduled gaps, maintenance, delayed recovery, alert baselines and overlapping releases were exercised. | No live endpoint or external notification destination was contacted by the product. |
| Recovery | Schema migration, invalid schema refusal, transaction rollback, forced child exit, simulated SQLITE_FULL, non-overwriting snapshots, restore into a second directory and a fresh Docker volume, old-session rejection and restart of the original volume. | SQLITE_FULL used SQLite's maximum page count. It did not fill a host disk. Results do not predict recovery times for large databases. |
| CostWire | Exact decimals and credits, zero denominators, incomplete periods, truncated tables, mixed currencies and overlapping allocations. | Synthetic Projects exports only. No live billing account access. |

### Browser regression

The test driver in WebKit scrolled the document while trying to center a visible popover item. The anchored menu correctly dismissed when its trigger moved offscreen. The regression now checks the visible hit target after animation, clicks within the test page, inspects both downloaded files, and repeats the downloads with Enter and Space. Tests also exercise theme changes, eight anchored controls, the date menu and audience filtering, campaign redaction, goal version selection, daily coverage, maintenance creation and cancellation, acknowledgement, and all 13 views at 390 CSS pixels. The test rejects unexpected page requests and script exceptions. Neither an HTTP response alone nor a scripted API call is counted as a successful browser download.

### Assistive technology

An isolated Linux desktop ran Orca 51.2 with Chromium 159.0.8154.58. The QA session used a synthetic site, a private virtual display, an isolated accessibility bus and a loopback-only network namespace. A reviewer inspected the speech generated by Orca for eight steps including sign-in, website choice, dates, filter controls, CSV and JSON menu items, chart navigation, date inspection and the tabular alternative. Focus returned to the site selector on Escape. Orca announced the estimated chart values and the prior-period values. It also appended its own slider-position percentage. That percentage describes position within the timeline.

The browser zoom control was set to 200% and read back. The viewport changed from 1,358 to 679 CSS pixels at the same window size. All 13 screens reflowed without document-level horizontal overflow. Tests did not involve a human listening to audio or a physical phone.

### Docker

A disposable WSL 2 distribution with no host-drive automount built the digest-pinned image from the standalone manifest. Docker Engine 29.10.2 and Compose 5.8.1 validated the configuration and ran the installation drill on Linux AMD64. Services used a private network without published ports. The application ran as UID 1000 with a read-only root, dropped capabilities, read-only source directory and dedicated data volume.

The drill created a schema 3 fixture, checked refusal before upgrade, upgraded to schema 5, imported a synthetic combined log with independent totals, and exercised a secure session with the configured proxy origin. It compared report values after an online snapshot and new-volume recovery, rejected a prior session, and restarted the original volume. No existing installation was mounted. The image scan examined 11 layers, compared 22 application files to their SHA-256 values and checked the application dependency directory for unexpected packages. The image inventory includes 18 Alpine packages. The prebuilt archive was loaded locally and checked against the original image ID. The source inventory records the pinned base images, npm packages and bundled fonts. The runtime inventory additionally records the installed Alpine package versions.

### Dependency checks

The final Linux AMD64 archive was reloaded by Docker with the same image ID. Trivy 0.77.0 scanned the saved image offline using a newly downloaded database. It reported zero known vulnerabilities across the detected Alpine and npm packages. The scanner flagged missing Alpine 3.25 end-of-life metadata. The scan did not establish support dates, binary-level Node coverage or application security. The npm advisory check for the locked project dependencies also reported zero findings.

The earlier Debian-based test image had 35 high or critical package findings. The runtime was changed to a separate Alpine stage with the Node binary, supporting libraries and only the runtime web-vitals files. The first Alpine image still had three high findings across BusyBox components. The release recipe requires patched versions and omits npm, Yarn and build tools at runtime. Only the final image is part of the release bundle. Scan again before publishing as advisory databases change.

## Measurement fixtures

Tests cover a browser-like document, a crawler asset, 404s, rotations, gzip, same-second duplicate requests, incomplete final lines, a changed prefix, DST, site/day identity changes, missing identity, ordered events, retries, filters, complete empty days, coverage gaps and late records. A deliberately small challenge set exercises human and automation labels independently from the classifier output.

| Fixture label | Likely browser | Bot signal | Unknown |
| --- | ---: | ---: | ---: |
| Human | 3 | 1 | 1 |
| Automation | 1 | 5 | 1 |

On **these 12 hand-authored examples**, bot signal precision is 5/6 and recall is 5/7. Likely-browser precision is 3/4 and recall is 3/5. Unknowns count against recall. A human using a headless browser and an automated client using a normal browser signature illustrate both directions of error. These examples were selected to exercise edge cases and are unsuitable for estimating field accuracy.

## Local performance baseline from RC1

AMD Ryzen 7 7800X3D, Windows 10.0.26300, Node 24.16.0. Each row uses a new database, one log-only site, six UTC days, one document route and 250 repeating browser signatures per day. Every run checked input totals, zero new rows on replay, report totals and 1,500 fixture visitor-days. Report times are five sequential, uncached in-process calls. Nearest-rank p95 here is the slowest call. RSS is process peak memory.

| Rows | First import | Replay | Report p50 | Report p95 | Peak RSS | Database after checkpoint |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 157 ms | 4 ms | 43 ms | 47 ms | 85,832 KiB | 3,170,304 bytes |
| 100,000 | 2,409 ms | 26 ms | 212 ms | 240 ms | 163,984 KiB | 30,490,624 bytes |
| 1,000,000 | 49,044 ms | 215 ms | 2,038 ms | 2,055 ms | 273,408 KiB | 304,349,184 bytes |

The loopback workload used 100,000 stored browser views. A first HTTP report took 219 ms and an unchanged repeat took 2 ms. Six rounds each started four concurrent report requests alongside ten sequential event writes, followed by one reconciliation read. Across 30 reads p50 was 3 ms and p95 was 185 ms. Across 60 writes p50 was 1 ms and p95 was 2 ms. The workload checked each committed batch and rejected a mismatched site scope. Report reuse is limited to five seconds, within one calendar day, with the same scope and query and no observed database commit. No service-level target was assumed.

## Reproduce the checks

Use a fresh extracted package, disposable test directories and an unprivileged service account. Pre-stage dependencies and engines. Limit test traffic to loopback.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:install
npm run package:check
npm run test:load
node scripts/benchmark.mjs 10000
node scripts/benchmark.mjs 100000
node scripts/benchmark.mjs 1000000
```

The TLS fixture uses OpenSSL to generate a temporary certificate for `checks.example`. An isolated runner without OpenSSL can mount a disposable key and certificate as `key.pem` and `cert.pem` under `WS_TEST_TLS_FIXTURE`. Check skipped tests explicitly.

Set `WS_ENGINE` to `chromium`, `firefox` or `webkit` and run `npm run test:browser` individually. Set `WS_BROWSER` when supplying a matching preinstalled executable. Use a new temporary profile for every launch. On Windows, run on a hidden desktop and set `WS_ISOLATED_DESKTOP=1` from that launcher. The variable does not provide isolation. Use `WS_EVIDENCE` for output and `WS_CAPTURE=1` only when intentionally producing screenshots.

For the Compose drill, use a **disposable Linux VM** with a local Docker daemon, Node, Compose and a clean extracted archive. The harness refuses existing operator inputs, generates two random project names and removes its own temporary volumes at the end. This is independent of normal installation.

```sh
docker build --pull -t web-stats:test .
node scripts/container.mjs web-stats:test
```

Set `WS_TEST_SUBPATH=1` to exercise dashboard and API traffic behind a simulated reverse proxy prefix. The test rejects requests outside the assigned directory.

## Publication checks

RC2 addresses the independent RC1 source review with regression tests for account recovery, delivery IDs, multi-day reconciliation, counts-only filters, rate-limit expiry, proxy trust, logout and credential display. This is a code review, not security certification. Use the [signature verification procedure](../README.md#verify-a-release) and check the signing fingerprint through a trusted publisher channel.

The maintainer completed the deferred v0.1.1 checks after publication. For future releases, complete those reviews and verify [private reporting](../SECURITY.md) before distribution. Validate representative traffic before making field-accuracy claims and test actual workloads before setting capacity targets. Publication and production changes require separate authorization.
