# Web-Stats

**ExtraHighEffort Labs · EffortKit 05 · Local release candidate 0.1.0-rc.2**

See how a traffic change affected your websites. Follow a day from browser activity to the requests that reached your server, then check errors, conversions and deployment timing. Web-Stats runs on your own host. It does not require a hosted account.

![Overview of a synthetic website](docs/images/overview.png)

## Verify a release

Check the public key's SHA-256 fingerprint against an independently trusted ExtraHighEffort Labs announcement. The fingerprint covers the DER-encoded SubjectPublicKeyInfo. The public key and the checksum file alone cannot prove who supplied them. Use the following commands from the directory containing the downloaded release files, then extract the ZIP. Stop if any check fails.

```sh
openssl pkey -pubin -in RELEASE-KEY.pem -outform DER | openssl dgst -sha256
openssl dgst -sha256 -verify RELEASE-KEY.pem -signature SHA256SUMS.sig SHA256SUMS
sha256sum --check SHA256SUMS
```

RC2 uses a dedicated P-256 key. The detached signature is DER-encoded ECDSA with SHA-256. Use the [release public key](RELEASE-KEY.pem) only after verifying its fingerprint.

## Try it locally

Use Node 24.16 or a newer 24.x patch with npm. Run commands from this directory.

```sh
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm run demo
```

Open [the dashboard](http://127.0.0.1:4317). On first launch in a terminal, use the one-time code displayed locally to create the demo owner. If you need another code, set `WS_DEMO=1` in a separate terminal and run `npm run setup` there. Demo data stays in a separate SQLite file. No provider calls, external probes, log imports or cost connections run in demo mode.

The demo uses fixed observations relative to first launch. Five-minute activity empties naturally. Stop the demo with Ctrl+C before starting another service on the same port.

## Start your own workspace

```sh
npm run setup
npm start
```

Use the same data directory for both commands. The one-time code expires in 15 minutes. The empty workspace starts with no websites. The default listener is local only.

1. Create the owner account, then choose **Add website**. Enter a hostname and select logs, browser or both.
2. Start with **counts** to collect views without visitor identifiers. Choose **daily** only if your site should estimate visits, visitor-days and funnels. Browser estimates require a trusted reverse proxy configured as described in [operations](docs/OPERATIONS.md). Review [how measurement works](docs/MEASUREMENTS.md).
3. Choose the routes and events that may be stored. **Settings → Setup** shows instructions for the chosen site. Connect a dedicated combined access log, or install the optional script behind your own HTTPS endpoint. Both sources can run together.
4. Open **Today** and check the first observations. Check the source, then use **Settings → Coverage** to confirm each closed day or reopen one with missing data. Comparisons intentionally stay unavailable until both periods have coverage.
5. Use **Monitor → Monitor production** to inspect availability, response latency, incident history and releases. Probes are off until you configure them.

## Docker Compose

Run from the package directory with Docker and the Compose plugin.

```sh
docker compose up --build -d
docker compose exec web-stats node src/cli.mjs setup
```

Visit [127.0.0.1:4317](http://127.0.0.1:4317). Compose publishes only to loopback and stores SQLite in a named volume. See [operations](docs/OPERATIONS.md) for HTTPS, log mounts, checks, backups, upgrades and recovery. For upgrades from the alpha, back up and follow the [schema 5 upgrade steps](docs/OPERATIONS.md#backup-upgrade-and-recovery) before starting the new image.

### Use the prebuilt Linux image

For Linux x86-64, verify the release checksums and extract the source ZIP. Place the matching image archive beside the extracted `web-stats` folder. From that folder, load the image and use the local-only image override.

```sh
docker load --input ../web-stats-0.1.0-rc.2-linux-amd64.tar.gz
docker compose -f compose.yaml -f compose.image.yaml up -d --no-build --pull never
docker compose -f compose.yaml -f compose.image.yaml exec web-stats node src/cli.mjs setup
```

Keep the same Compose files for subsequent commands. Add `-f compose.sources.yaml` to enable a configured source mount. See [operations](docs/OPERATIONS.md) before attaching logs or enabling probes.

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

Web-Stats is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE), [third-party notices](THIRD-PARTY-NOTICES.md) and the [security policy](SECURITY.md). This release candidate has not been published.
