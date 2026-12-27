# How to read the numbers

For acquisition, completed transfers, retries, short-lived estimates, independent GitHub counters and per-download CostWire allocation, see [website and download analytics](DISTRIBUTION.md#read-the-report).

For a single-page app that redirects through a loading screen, add `data-wait-paths="/,/app" data-wait-for="[data-workspace-ready]"` to its tracker tag alongside `data-spa`. Use a selector that matches only rendered content. The example waits on the root path and on `/app` and its descendants. If the browser leaves before the element appears, that temporary screen produces no pageview. The destination follows its own path rules. A missing element or invalid selector leaves the affected view uncounted. The tracker never sends the selector or the element contents. Sites without both attributes still record views immediately.

On sites with their own consent controls, `data-consent="analytics=v1.granted"` requires that exact existing cookie value at initialization and before each event. It never writes a cookie or sends the marker. After granting consent, load the script or reload the page. Use `data-source="off"` to omit referral attribution and `data-exclude="/account,/unsubscribe"` to skip paths and their subpaths, including client-side navigation. Omit the script entirely on sensitive pages.

The demo is generated. In a normal installation every number starts from an accepted observation or an explicit allocation. A dash in the dashboard, `null` in JSON and **Unavailable** in a CSV indicate missing or inapplicable evidence. A positive count with partial coverage is a count of observations received so far. A zero with partial coverage does not establish that an event never happened.

## Choose the source

| Mode | Audience charts | Origin charts |
| --- | --- | --- |
| logs | Inferred document requests from likely browsers | Accepted access log records |
| browser | Pageview signals from likely browsers | Unavailable |
| both | Pageview signals from likely browsers | Accepted access log records |

A document candidate is a GET with status 200 or 304 outside common static and API prefixes and without a common file extension other than HTML. Revalidation, prefetch, unknown static routes and unusual APIs can affect this heuristic. Server logs omit some cache hits. Tracker blocking, loss of network access and missing consent can suppress browser signals. The service never adds logs to browser pageviews. A mixed fleet can display observed counts with a source warning. Select one method before comparing periods.

### Tracking a visit

- **Counts** is the default. Each qualifying view contributes to the breakdown for that view. There are no visitor estimates, sessions, attributed conversions, session funnels or cost ratios. Events, exceptions and vitals retain their own dimensions and match filters directly. An event on a different path does not inherit an earlier page's path.
- **Daily** computes a keyed pseudonym from site, calendar day, address and up to 768 characters of the user agent. It persists the digest with the observation. The installation key is stored in the database. For browser observations this requires a correctly configured trusted proxy. Without one, visitor estimates and session metrics are unavailable. The address in a dedicated log remains independent of the proxy setting. Missing or unproven browser identity sources suppress estimates for the affected days and the total period. Verified days on either side retain their own estimates. The `identityGaps` array identifies the affected sites and dates. Daily grouping is pseudonymous. A party with the database and candidate inputs could reproduce the grouping. Shared networks can merge people and changing devices or addresses can split them.
- A visitor-day estimates one distinct qualifying signature on one site on one calendar day. Visiting two sites on two days can contribute four visitor-days. With no usable address the affected audience estimate is unavailable. Five-minute activity uses recent qualifying views with these same boundaries. It can double count a visitor across midnight. A blank active estimate with no recent observations does not prove a site is idle.
- A visit starts at a qualifying view and ends after 30 minutes without another qualifying observation or at local midnight. When a visit is available, groups and filters refer to its first view. When no signature can be established, individual browser signals use their own labels. One eligible session can convert once. Conversion rate is converted sessions divided by eligible visits. A zero denominator yields no rate.
- An ordered funnel counts sessions reaching each successive event within 30 minutes of entry. Repeated event IDs do not advance the funnel. An event before the first view cannot start a visit. Browser events use arrival order for tied timestamps. Authenticated server events are counted separately and excluded from session attribution and filtered reports. Event delivery order, blocking and pseudonym collisions can affect funnels. The editor preserves prior definitions. Reports select the goal and ordered steps effective at period end, applying the same version to the preceding window. Select an earlier version to reproduce its rules. Changing a definition does not recover uncollected events.
- Browser navigation includes the initial pathname and, with `data-spa`, pathname changes observed through pushState, replaceState or popstate. Query and fragment changes do not create pageviews. Route templates are matched in configured order. Put exact paths before patterns like `/items/:id`. All other paths become `(other)`.

## Coverage and comparisons

One database uses one fixed IANA calendar zone. Date endpoints are inclusive. Internal intervals run from local midnight up to the next midnight, including shorter and longer daylight saving days. The previous period is the immediately preceding equal number of calendar days. Today stays partial. A missing day breaks the chart line. In a partially observed fleet the summed rows can include only the sites with input. Inspect each site's coverage before drawing conclusions.

By default an operator confirms each closed day independently per input after inspecting collection continuity. Optional automation reconciles raw log totals separately and samples tracker availability. A confirmed browser day describes observed collection coverage. Consent, filtering and blockers can still exclude visits. See [operations](OPERATIONS.md). An empty confirmed day can contribute zero. Browser confirmation describes the availability of collection for the participating audience. It cannot account for people who blocked tracking. A newly imported log record reopens its day for verification. The dashboard requires complete primary coverage on both sides and compatible measurement methods to show changes. Origin coverage is separate. Visit filters leave origin traffic, probe measurements and incidents site-wide.

For replay, log import uses a keyed line digest, a count of identical occurrences within a contiguous timestamp and a checked file prefix. This handles an appended duplicate in the same second and a rotated copy of previously accepted rows. Independent streams, interleaved timestamps and identical rows split across distinct files can still be ambiguous. Dedicate one ordered log stream to each website. Malformed lines, oversized input, pending partial lines and missing rotations require operator review.

## Classification and enrichment

The `ua-1` rules choose one category per request. A vendor **verified** match means a corresponding crawler signature and matching unexpired operator-supplied network at import. A **declared** signature alone is an unverified claim. **Suspected** automation includes specific clients such as headless browsers. A **monitor** matches a monitoring signature. **Likely** means a browser signature matched. Everything else is **unknown**. Bot signals total the first four categories. Status alone does not classify automation. A headless tool may serve a person, and automation can imitate a browser. No field accuracy percentage has been established.

Vendor ranges are optional entries in the configuration's `vendors` array. Each has a `vendor` of Googlebot, Bingbot, OpenAI, Anthropic or Perplexity, a `cidr` and an ISO `expires` timestamp. Verify the provenance, validity dates and permissions of your data locally. Historical classification stays as imported. The service does not fetch lists.

Campaign attribution is off unless you list allowed `utm_campaign` values. Only an exact label is stored. Every other campaign is grouped under **Untagged**. Session reports attribute the first qualifying view. Counts-only reports attribute individual observations. A tracker never submits a raw query string.

Referrers are reduced to an allowed hostname, a known source category, an internal label, other referrals or direct / unknown. Device and browser are broad user-agent families. Country codes come from the source log or a trusted, configured proxy. Missing geography stays unknown. No IP geolocation lookup runs.

## Performance and operations

| Signal | Reading |
| --- | --- |
| Origin p95 | Nearest-rank 95th percentile of accepted timed requests in milliseconds, including errors and automation. |
| LCP, INP and CLS | Nearest-rank 75th percentile of valid tracker samples. LCP and INP are milliseconds. CLS is unitless. A page without an interaction may have no INP. Each reading includes its own sample count. |
| Exceptions | Sanitized error classes and route templates from participating likely browsers. No messages or stacks. One view can produce several exceptions. |
| Check latency | Local HTTPS HEAD round-trip time, including connection setup, among successful checks. Summaries pool successful samples and compute p50 and p95. |
| Availability | Successful checks divided by scheduled checks for a completely observed interval. A 2xx or 3xx succeeds. There is no redirect follow. A recorded timeout or HTTP failure fails. No recorded probe means a gap, including a DNS lookup failure. Scheduled maintenance excludes the indicated slots from both numerator and denominator. The dashboard and CSV report exclusions. An entirely excluded window has no availability value. A local probe cannot measure global availability or prove continuous uptime. |
| Downtime | Three consecutive failed checks open an incident by default. Two healthy checks confirm recovery. Five successful responses over 400 ms open a latency incident. A missing scheduled sample or maintenance window breaks a sequence. Checks continue during maintenance and do not open or resolve incidents. Only windows that have not yet begun may be cancelled. Acknowledgement changes only inbox state. |
| Daily signals | Confirming the latest log day evaluates the 5xx threshold, initially 1% at 100 requests or more. Traffic anomalies require at least three of four preceding matching weekdays with a median of at least 100 requests. The difference must exceed the largest of 50, four median absolute deviations and half the median. A new transition is recorded only when incident state changes. |
| Deployment comparison | Adjacent 24-hour or 72-hour windows in elapsed time around a timestamp. The report must contain both windows, with no other release from that site in them. Each measurement requires its own coverage. Error share is 5xx per 100 requests. Browser errors are occurrences per 100 views. Timing alone cannot show cause. |

## Optional operating cost

Select a closed net CostWire Projects export of at most 90 days, one project and one website. Verify that billing dates and zone match, the project is complete, and all charges belong to this site. The importer rejects overlapping allocations, running reports, non-informational notes and ambiguous project rows. It stores dates, a keyed project reference, currency, quality label and the exact signed amount in billionths of a currency unit. It does not store the report or connect to a provider.

The ratio requires matching dates, one currency across all sites, a positive visitor-day estimate, complete coverage and no visit filters. Exact decimal input and signed credits are supported. The displayed nine-place ratio rounds to the nearest billionth, with ties away from zero. Both the denominator and upstream allocation may be estimated. An unavailable allocation never becomes free hosting.

### Investigating changes

Route discovery uses a fixed list of non-personal first segments. It never learns arbitrary URL strings from traffic. The Pages report categorizes normalized paths, shows audience views and keeps unfiltered origin totals separate. Error groups retain the safe route, browser family and device class, or the HTTP status and classifier for origin errors. No exception messages or stacks are collected. Group timing includes the sample count. An origin p95 is computed from timed HTTP rows and a vital p75 from submitted browser measurements.

An estimated cost per converted visit divides assigned net cost by visits that reached a single site's named goal. The period must have full coverage, no visit filters, a positive visitor denominator and a goal definition effective by the start. Arguments spanning currency changes, overlap or missing days are not combined. A goal can represent intent alone.
