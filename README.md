# Web-Stats

**ExtraHighEffort Labs · EffortKit 05 · 0.2.0**

[Download v0.2.0](https://github.com/ExtraHighEffort-Labs/Web-Stats/releases/tag/v0.2.0) · [Try the launch-day demo](https://extrahigheffort-labs.github.io/web-stats/#demo) · [Run locally](#try-it-locally) · [Verify the files](#verify-a-release) · [Report a vulnerability privately](https://github.com/ExtraHighEffort-Labs/Web-Stats/security/advisories/new)

## Website and software distribution

Use **Downloads** to compare independent HTTP transfers with GitHub release counters, inspect marketing journeys and create links for approved campaigns. The [distribution guide](docs/DISTRIBUTION.md) covers self-hosting, approval rules, cache budgets, verification, cost attribution and rollback. Delivery is a separate opt-in process. A download cannot confirm installation.

Run `npm run preview:downloads -- /path/to/new-preview.html` for an offline interactive example with synthetic data. The same screen is available in a fresh `npm run demo` workspace. Back up an existing workspace before upgrading to schema 6. [See upgrade and recovery steps](docs/OPERATIONS.md#backup-upgrade-and-recovery).

**Manual checks.** The maintainer confirmed the physical phone and screen reader checks passed on 0.2.0. [Verification details](docs/VALIDATION.md)

See how a traffic change affected your websites. Follow a day from browser activity to the requests that reached your server, then check errors, conversions and deployment timing. Web-Stats runs on your own host. It does not require a hosted account.

![Overview of a synthetic website](docs/images/overview.png)

## Production insights

Open **Settings → Configure** to group safe route families or enable named actions. Refresh the tracking tag when you change the browser policy. The **Pages** and **Performance & errors** screens connect normalized paths to counts, latency, Core Web Vitals and grouped failures. **Monitor production** shows independent checks, daily verification, build changes and weekly snapshots when configured. The [automation guide](docs/OPERATIONS.md#automation) covers each input, including offline country lookup and local CostWire sync.

## Install with Docker

From the source directory, run this command in a private terminal with Docker Compose installed. For a downloaded release, [verify the files](#verify-a-release) first. For an existing installation, follow [backup and upgrade](docs/OPERATIONS.md#backup-upgrade-and-recovery) first.

```sh
docker compose run --rm --build setup
```

Open [127.0.0.1:4317](http://127.0.0.1:4317) and enter the **one-time code** from the terminal to create your owner account. The code expires in 15 minutes. Run `docker compose run --rm setup` for a replacement. Once an owner exists, the command just points you to sign in. The service stays up in the background. Run `docker compose stop` to stop it and `docker compose start` to resume.

The default installation listens on host loopback and keeps its database in a Docker volume. **Before tracking public visitors**, serve Web-Stats behind [HTTPS](docs/OPERATIONS.md#https-and-source-boundaries), set `WS_ORIGIN` to the exact analytics origin and open Setup at that address. A loopback snippet points at each visitor's own device.

## Connect your first site

Already run Nginx? [Enable site discovery](docs/OPERATIONS.md#discover-nginx-websites), then choose **Settings → Discover sites**. Select one or more sites with dedicated logs and connect them without adding JavaScript. New sites use counts only unless you choose daily estimates. The inventory also explains which sites need a separate log.

1. **Connect** — Select **Add website** and enter the exact domain, including `www` if applicable. Browser script and Counts only are the defaults. Expand **Collection** before connecting if you need logs for bots and 5xx responses, or daily estimates for visits and funnels. These choices are fixed. Browser estimates require a [trusted proxy](docs/OPERATIONS.md#settings).
2. **Track** — Click **Copy script** and paste it once inside the shared `<head>` after any required consent. Only allowed routes and events are named in reports. Customize them in **Settings → Configure** and recopy the snippet after changes. Log collection has [separate instructions](docs/OPERATIONS.md#read-only-collection).
3. **Monitor** — For a site you control, click **Enable checks**. The default is an HTTPS HEAD request to `/` once a minute. Set a different path or interval under **Check settings** before enabling. Open **Monitor → Monitor production → Uptime checks** to pause or resume.
4. **Verify** — Visit the site and watch **Connection status** update automatically. A browser pageview, an access log entry and a successful uptime check are separate signals. Reopen **Settings → Setup** at any time. Review the first observations under **Today**.

No API keys are required. [How measurement works](docs/MEASUREMENTS.md) explains estimates and gaps. **Settings → Coverage** lets an owner confirm closed days after independent review. Comparisons wait for coverage on both sides.

## Verify a release

Check the public key's SHA-256 fingerprint against the [0.2.0 signing key](https://extrahigheffort-labs.github.io/keys/web-stats-0.2.0.txt). The [original 0.1.1 announcement](https://extrahigheffort-labs.github.io/keys/web-stats-0.1.1.txt) lists the same fingerprint. The fingerprint covers the DER-encoded SubjectPublicKeyInfo. The public key and the checksum file alone cannot prove who supplied them. Use the following commands from the directory containing the downloaded release files, then extract the ZIP. Stop if any check fails.

```sh
openssl pkey -pubin -in RELEASE-KEY.pem -outform DER | openssl dgst -sha256
openssl dgst -sha256 -verify RELEASE-KEY.pem -signature SHA256SUMS.sig SHA256SUMS
sha256sum --check SHA256SUMS
```

The detached signature is DER-encoded ECDSA with SHA-256. Use the [release public key](RELEASE-KEY.pem) only after verifying its fingerprint. Verify the signature and checksums supplied with version 0.2.0 before loading the image or running the source.

## Try it locally

Use Node 24.16 or a newer 24.x patch with npm. Run commands from this directory.

```sh
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm run demo
```

Open [the dashboard](http://127.0.0.1:4317). On first launch in a terminal, use the one-time code displayed locally to create the demo owner. If you need another code, set `WS_DEMO=1` in a separate terminal and run `npm run setup` there. Demo data stays in a separate SQLite file. No provider calls, external probes, log imports or cost connections run in demo mode.

The demo uses fixed observations relative to first launch. Five-minute activity empties naturally. Stop the demo with Ctrl+C before starting another service on the same port.

## Start a workspace with Node

```sh
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm run setup
npm start
```

Use the same data directory for setup and startup. Open [the dashboard](http://127.0.0.1:4317) and enter the one-time code within 15 minutes. Then [connect a website](#connect-your-first-site).

### Use a matching prebuilt Linux image for 0.2.0

For the stable release only, extract `web-stats-0.2.0.zip` next to the verified Linux AMD64 image archive. From inside the extracted `web-stats-0.2.0` folder, load the image and start setup with the image override.

```sh
docker load --input ../web-stats-0.2.0-linux-amd64.tar.gz
docker compose -f compose.yaml -f compose.image.yaml run --rm --pull never setup
```

Keep the same Compose files for subsequent commands. Add `-f compose.sources.yaml` for [read-only log collection](docs/OPERATIONS.md#read-only-collection). Dashboard uptime checks work without this file.

## What you can investigate

- **Overview** compares completed periods. Change the main metric, switch to bars or the data table, inspect a day and filter the source list.
- **Traffic** separates crawler evidence from likely browsers, other automation and unknown traffic. See campaign labels you allow on each site and countries supplied by local input.
- **Conversions** separates event occurrences from sessions that reached a goal. Save ordered steps in site settings and select a previous goal version when you need to reproduce an analysis.
- **Monitor** groups HTTP 5xx and browser exceptions, compares releases, and records downtime and recovery in the local inbox. Optional signed notifications and planned maintenance are available.
- **Costs** imports an explicitly allocated project from a completed CostWire report. It never requests provider credentials.

![Self-hosted monitoring on synthetic checks](docs/images/monitor.png)

[Dark theme](docs/images/dark.png) · [Mobile](docs/images/mobile.png) · [HTTP API](docs/API.md) · [Verification](docs/VALIDATION.md) · [Security](SECURITY.md) · [Changes](CHANGELOG.md)

## Development and distribution

Use `npm ci --ignore-scripts`, then `npm test`. Browser tests need an installed matching engine and isolation. See [validation](docs/VALIDATION.md) for the tested scope. `node scripts/package.mjs` checks the release allowlist. Pass a new directory outside the source tree as its argument to write a standalone copy with SHA-256 checksums, dependency metadata and a CycloneDX inventory. Use the clean package as your build context. See [release verification](docs/VALIDATION.md) for the container and workload tests.

Web-Stats is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE), [third-party notices](THIRD-PARTY-NOTICES.md) and the [security policy](SECURITY.md).
