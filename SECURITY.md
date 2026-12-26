# Security and privacy

## Reporting a vulnerability

Use [Report a vulnerability](https://github.com/ExtraHighEffort-Labs/Web-Stats/security/advisories/new) to send a private report to the maintainers. Sign in to GitHub if prompted. You can also open **Security → Report a vulnerability** on the Web-Stats repository. [GitHub’s private reporting instructions](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately) explain what happens next.

For a private evaluation build, report concerns directly to the operator who provided it. Do not post sensitive details to public issues. Include the version, impact and a minimal reproduction with synthetic data. Omit account credentials, access logs and real visitor details.

## Supported versions

Fixes target the current release line. Upgrade after backing up and testing a restore. No response time or long-term support commitment is advertised.

## Trust boundaries

- Run one instance under a dedicated, unprivileged account. Keep the service on loopback. Use TLS and a controlled reverse proxy for remote access. Keep operator routes private. Restrict public traffic to the tracker and the necessary collection route. Review [proxy and storage settings](docs/OPERATIONS.md).
- The first owner needs a single-use code obtained on the host. It expires after 15 minutes. Passwords use scrypt with a random salt and N=131072, r=8 and p=1. Login work is bounded. The dashboard uses a 12-hour HttpOnly, SameSite=Strict session cookie with Secure on HTTPS. Cookie writes require an exact Origin match. Login and collection rate limits are local to one process. Configure independent request, bandwidth and concurrency limits at the edge.
- Readers can inspect full reports, including live data, incidents and cost allocations for their assigned site. A read token has equivalent site report access. An ingest token can change event history, release markers and coverage, which affects alerts and comparison eligibility. Keep tokens on trusted servers, grant short lifetimes and revoke unused access. Never put tokens in browser code.
- Origin checking on the public collector limits browser submissions. Untrusted clients can fabricate traffic and user agents. Treat these statistics as operational evidence. Do not use them for access control, billing settlement or fraud decisions. An authorized filesystem operator has full control of the database.
- Probes and optional webhook delivery require operator-specified destinations. A webhook receives incident metadata across the whole workspace. Protect and rotate its signing secret separately. A database restore requires a new local owner setup and explicit reader reauthorization. Restrict egress and grant endpoint access accordingly. Only enable them for a site you control. Restrict egress independently. Use dedicated read-only log sources. Trust neither remote payloads nor externally supplied database files or configuration.
- The app stores aggregated labels and normalized observations. Rate limits use a per-process key for address digests, separate login and collection capacity and a 30-second cleanup interval. Addresses are not trusted for daily browser grouping until the operator explicitly configures a proxy. The service retains keyed deduplication values. Report workers reuse at most one scoped result for up to five seconds. A database commit invalidates that result. Daily grouping adds a pseudonym. Raw proxy logs, request traces, local exports, cache snapshots and backups may contain additional data and need separate controls. Keep backup files protected and encrypted outside the host.
- Review consent, disclosure, access rights and retention for your use case. The optional tracker checks DNT and Global Privacy Control. Those signals do not remove upstream server logs. Disable collection where required. Keep personal details out of configured routes, deployment labels, account names, domains and event names.
- Review the [measurement model](docs/MEASUREMENTS.md), [recovery procedure](docs/OPERATIONS.md) and [verification limits](docs/VALIDATION.md). No independent security or privacy certification has been performed.

Design references include the OWASP guidance on [password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) and [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
