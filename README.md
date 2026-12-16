<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-dark.svg">
    <img alt="InfraLens" src="public/brand/logo-light.svg" width="352">
  </picture>

  <h1>InfraLens</h1>
  <p><strong>Your infrastructure. In focus.</strong></p>
  <p>A local-first, read-only workspace for infrastructure resources and authorized database connections.</p>
  <p>
    <a href="https://github.com/daniele21/localstack-explorer/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/daniele21/localstack-explorer/actions/workflows/ci.yml/badge.svg?branch=main"></a>
    <img alt="LocalStack 4.10 tested" src="https://img.shields.io/badge/LocalStack-4.10_tested-2563EB">
    <img alt="Node.js 22.12+" src="https://img.shields.io/badge/Node.js-22.12%2B-0B1E3B">
  </p>
  <p><a href="#quick-start">Quick start</a> · <a href="#features">Features</a> · <a href="#configuration">Configuration</a> · <a href="#development">Development</a></p>
</div>

## Why InfraLens?

When developing against LocalStack, inspecting stored artifacts and debugging asynchronous jobs should not require a separate cloud account or a full AWS management console.

InfraLens connects to your **existing local emulator** and provides a focused interface for object storage, message queues and service health. It is designed for everyday debugging: find a JSON artifact, inspect a job payload, check queue depth or download a previous object version.

- **Local-first:** no hosted backend, telemetry, account or Explorer-specific license service.
- **Read-only:** inspect resources without uploading, deleting, purging or consuming messages.
- **Independent:** no changes to your application's code, Docker Compose file or LocalStack container.
- **Minimal:** one local web server, no database, no Docker socket access.

The Explorer is an independent project. It is not affiliated with or endorsed by LocalStack or AWS, and does not change the licensing requirements of your LocalStack installation.

## Quick start

### Prerequisites

- Node.js **22.12 or newer** and pnpm **10.20.0** (the version pinned in `package.json`).
- An existing LocalStack instance exposing its HTTP endpoint on your machine, with S3 and/or SQS enabled. LocalStack Community 4.10 is covered by the integration tests.
- Docker, Colima or another compatible runtime may host LocalStack. Explorer itself does not need Docker.

Check your emulator first:

```bash
curl -fsS http://127.0.0.1:4566/_localstack/health
```

Clone and launch:

```bash
git clone https://github.com/daniele21/localstack-explorer.git
cd localstack-explorer
bash scripts/start.sh
```

Open **[http://127.0.0.1:8787](http://127.0.0.1:8787)**.

The launcher installs dependencies from the committed lockfile, builds the frontend and starts the server. It does not create, restart or reconfigure LocalStack. Stop Explorer with `Ctrl+C`; your emulator continues running.

For development with live reload:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

## Features

### S3 Explorer

| Capability | Description |
| --- | --- |
| Bucket browser | List buckets and navigate object prefixes as folders. |
| Search | Filter the current page or recursively search object paths across a bucket or folder. |
| Storage summary | Calculate current object count and total bytes, with progress and cancellation. |
| Object inspector | See size, modification time, content type, ETag and metadata. |
| JSON viewer | Formatted text, expandable tree, literal search and copy. |
| Download | Save the original object using its filename. |
| Version history | Inspect and download previous versions and see delete markers. |

Recursive scans run on demand and traverse S3 listing pages; they do not download all object bodies.

### SQS Monitor

| Capability | Description |
| --- | --- |
| Queue browser | Discover and filter queues in the configured local AWS environment. |
| Queue depth | Approximate pending, in-flight and delayed message counts. |
| Live refresh | Optional automatic refresh every five seconds. |
| Message inspector | Manual snapshots of message bodies and attributes, including invisible and delayed messages. |
| Dead-letter queues | Inspect redrive policies; potential DLQs are highlighted by name. |

Message inspection uses LocalStack's [SQS developer endpoint](https://docs.localstack.cloud/aws/services/sqs/) (`/_aws/sqs/messages`), not the normal AWS `ReceiveMessage` operation. It does not intentionally consume messages or change visibility or receive counts. If the developer endpoint is unavailable, the inspector reports an error instead of falling back to consumption.

### Health

View the endpoint, connection status, emulator version and edition, and active services. Expected S3 and SQS states remain visible even if disabled. The emulated AWS region is a backend setting, not a UI control.

## Configuration

The defaults work with a typical LocalStack instance published on port 4566. Override settings using environment variables when starting the process:

| Variable | Default | Purpose |
| --- | --- | --- |
| `LOCALSTACK_ENDPOINT` | `http://127.0.0.1:4566` | Local emulator HTTP origin |
| `LOCALSTACK_REGION` | `us-east-1` | Emulated SDK region |
| `LOCALSTACK_ACCESS_KEY_ID` | `test` | Local account access key |
| `LOCALSTACK_SECRET_ACCESS_KEY` | `test` | Local account secret key |
| `EXPLORER_PORT` | `8787` | Explorer's local web port |

For example:

```bash
LOCALSTACK_REGION=eu-west-1 EXPLORER_PORT=8788 bash scripts/start.sh
```

The region is only an emulated namespace: it does not determine where your physical data is stored. Match your application's local region and account credentials, particularly when SQS queues are missing. Use local credentials only, never production AWS credentials. Environment variables are read directly; `.env` files are not loaded automatically.

Only HTTP origins on `127.0.0.1` are accepted for the LocalStack adapter. Remote database connections use a separately installed provider and a TLS-enabled loopback transport.

## Architecture

```mermaid
flowchart LR
    UI["Browser · React"] -->|Same-origin HTTP| API["Local Node.js / Express"]
    API -->|AWS SDK v3| S3["S3"]
    API -->|AWS SDK v3| SQS["SQS"]
    API -->|Developer HTTP API| SQS
    API -->|Health HTTP API| H["Instance health"]
    subgraph LS["Existing LocalStack · loopback"]
        S3
        SQS
        H
    end
```

The browser communicates only with the Explorer server. The server calls LocalStack using an explicit endpoint and local credentials. This avoids direct browser-to-emulator CORS, DNS and local-network permission issues. S3 objects and SQS messages stay in LocalStack; Explorer does not maintain a separate resource database.

**Stack:** TypeScript, React, Vite, Express and AWS SDK for JavaScript v3.

## Safety and operational limits

Explorer is a single-user local debugging tool, not a hosted admin console.

- The server binds to `127.0.0.1`, checks Host, Origin and fetch-site headers, and exposes read-only API routes. Do not expose it through a public proxy or tunnel.
- There is no authentication inside Explorer. Local processes and users able to access the local port may inspect sensitive artifacts. Treat downloads and copied payloads accordingly.
- Payloads are rendered as text, never executable HTML. Downloads use attachment headers.
- S3 previews are limited to 256 KiB. Download the object for full contents. Recursive scans display the first 1,000 matches while counting all scanned matches. Storage totals cover current objects only, not historical versions; concurrent writes can change results.
- SQS counters are approximate. Inspection is manual and displays the first 100 messages from the returned snapshot. Very large queues may still produce large responses from LocalStack.
- DLQ name highlighting is heuristic, not authoritative. Check the source queue's redrive policy for confirmation.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Disconnected | Run `curl -fsS http://127.0.0.1:4566/_localstack/health` and check your port mapping. |
| No buckets or queues | Confirm S3/SQS are enabled and local credentials match your application. For SQS, also check the region. |
| Docker Desktop is empty | If you use Colima, run `docker --context colima ps`. Explorer connects to the HTTP endpoint, not the Docker engine. |
| Message inspection unavailable | Your LocalStack version may not support the developer endpoint. Queue attributes remain available. |
| Port 8787 already in use | Start with `EXPLORER_PORT=8788 bash scripts/start.sh` and open the new port. |
| Node/pnpm install error | Verify `node --version` and `pnpm --version` against the prerequisites. |

You can cross-check resources with the `awslocal` CLI, if installed:

```bash
awslocal s3 ls
awslocal sqs list-queues --region us-east-1
```

## Development

```text
localstack-explorer/
├── src/
│   ├── server/       # Configuration, AWS clients and read-only HTTP API
│   └── web/          # S3, SQS, health and JSON viewer
├── public/brand/     # SVG logos, app icon and favicon
├── scripts/          # Local launcher
├── test/             # Unit and LocalStack integration tests
├── e2e/              # Playwright browser tests
└── .github/workflows/ # Continuous integration
```

```bash
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
```

The [CI workflow](https://github.com/daniele21/localstack-explorer/actions/workflows/ci.yml) runs three independent checks:

| Check | Coverage |
| --- | --- |
| Unit and build | Configuration guards, response normalization, URL encoding, TypeScript and Vite build |
| LocalStack integration | Real S3 listing, recursive scan, preview, download and SQS inspection without consumption against a disposable 4.10 container |
| Browser | Chromium navigation, search, JSON viewer, download, mobile layout, reconnect flow and local branding assets using simulated API responses |

The integration test is opt-in outside CI (`EXPLORER_INTEGRATION=1 pnpm test`). **Use a disposable emulator**: the test creates and removes isolated, uniquely named buckets and queues. Do not enable it against a shared or production-like environment.

Browser CI also publishes desktop and mobile preview screenshots as the `brand-browser-preview` artifact on successful runs (available for seven days). The screenshots use synthetic data, not real customer resources.

## Brand

<img src="public/brand/icon.svg" width="64" alt="InfraLens app icon">

The stacked compass combines infrastructure layers with exploration. The visual identity uses deep navy, explorer blue and teal, with local system fonts and a compact dark interface.

See the [brand guidelines and SVG assets](public/brand/README.md).

## Feedback

For a bug or feature suggestion, open a [GitHub issue](https://github.com/daniele21/localstack-explorer/issues). Include the Explorer version, LocalStack version, relevant error text and reproduction steps. Remove credentials, customer data, job payloads and private artifact paths before sharing logs.

## Context and local links

The object and message inspectors highlight explicit identifiers, timestamps and business labels found in stored JSON (when present). These are source fields, not guessed relationships. S3 object and SQS queue links can be copied locally; explicit `s3://` references open the corresponding object. Identifier links launch a path search in the selected S3 bucket, including from SQS messages; change the bucket if necessary. Storage summaries show the earliest and latest last-modified timestamps of scanned objects, not a folder creation date. Dates distinguish S3 last modification, queue creation/modification, and message send/first receive timestamps. Prefixes are not real S3 folders and have no native creation date. Dates use the browser's local timezone; missing values are labelled. The application does not infer a job's completion time or fetch application database records.

SQS discovery checks the configured region, common local regions and regions of up to 20 visible S3 buckets. Queue inspection retains the discovered region; the list identifies which regions were checked. This is not exhaustive discovery of every possible AWS region or local account; set `LOCALSTACK_REGION` explicitly for other regions.

S3 opens in an activity view by default, grouping objects by stored paths and sorting by latest modification. Folder rows show descendant count, bytes and latest modification. Activity scans at most 20,000 objects per selected prefix, with explicit partial results, and shows up to 100 groups and recent objects. For the first eight displayed groups, a small matching JSON sample may be read to show explicit role/company/job labels. Grouping and sample labels are heuristic; actual run completion and application-specific relationships require authoritative application metadata.

The integration suite includes duplicate queue names in different regions, checking that the correct message payload is inspected, and uses the path-style SQS endpoint strategy. The activity scanner derives its dates from object metadata; it never equates these with job execution timestamps.

## Optional tenant database browser

LocalStack and database workspaces are independent. Remote providers are opt-in, use an approved read-only database role, and must not automatically modify infrastructure permissions. The core only accepts loopback database URLs and does not discover cloud credentials itself.

The Databases tab connects to explicitly configured local PostgreSQL connections and supports the Talentware job-title and organizational-unit tables. No database is queried until Connect is clicked. It lists active job titles, units, timestamps and explicit associations in both directions. Ordinary tenant profiles do not expose arbitrary SQL, employee records, writes, or remote credential discovery. The explicitly configured local Skill Engine profile below uses a separate table browser.

Install a PostgreSQL client (`psql`) if it is not already on PATH (macOS: `brew install libpq`, then `export PATH="$(brew --prefix libpq)/bin:$PATH"`). No extra Node dependencies are required. Start the server with a local connection:

```bash
export EXPLORER_TENANT='Local development'
# Set EXPLORER_DATABASE_URL privately, using your authorized database credentials.
# Example URL format: postgresql://reader:PASSWORD@127.0.0.1:5433/database
bash scripts/start.sh
```

For several connections, set EXPLORER_DATABASES_JSON to an array of objects with `id`, `label` and `url` fields. Only loopback URLs are accepted; for remote tenants, open your approved local database tunnel separately and use its forwarded port and correct database name. Use `?sslmode=require` for a TLS-enabled forwarded database connection. Prefer a dedicated database role granted SELECT only on the required tables. Credentials are not sent to the browser or written by Explorer; environment variables remain accessible to suitably privileged local processes. Do not commit credentials, expose the application through a tunnel, or connect without authorization. The server uses fixed SQL templates in explicit read-only transactions, bounded pages, and query timeouts. Profiles are static per server process and tenant labels are operator-provided; the app does not discover or authenticate cloud tenants automatically.

For a single tenant, `bash scripts/connect-db.sh` prompts for the tenant label, forwarded port, database name, user and password (hidden input), then starts Explorer. The tunnel must already be active. It does not retrieve or save credentials. The optional database CI job uses two disposable synthetic PostgreSQL databases and verifies the tenant switch and linked records. No production data is used.

### Local Skill Engine database

The Talentware Workforce launcher can register a static local profile with `id: "skill-engine-local"`, `kind: "skill-engine"` and the loopback database `talentware_skill_engine_local` (`sslmode=disable` for the local development connection). The profile's URL and credentials stay on the server. No database or credentials are provisioned by InfraLens and no other PostgreSQL databases are scanned.

Under **Databases → Local databases → Skill Engine · Local PostgreSQL → Connect**, InfraLens discovers readable user tables in that database, groups them by schema, and opens `generation_run` when available. Choose a table for paginated row previews (20 per page), column definitions and record JSON inspection with explicit S3 reference links. Timestamped tables are ordered newest first, followed by their primary key; tables without a primary key use physical tie-breakers. Pages may shift as runs are written: refresh to see new records. A changed record fingerprint prevents the detail view from silently opening the wrong row. Large records are explicitly truncated to 200,000 characters in the detail view.

This uses the existing local `psql` connection, read-only transactions, timeouts and response size bounds. Only catalog-listed base/partitioned tables with SELECT privilege are browsable; system schemas, views and foreign tables are excluded. There is no arbitrary SQL input. The generic endpoints reject managed session tokens and ordinary profiles; the tenant query policy remains unchanged. Read-only transactions do not make a privileged local development identity equivalent to a dedicated least-privilege reader.

If upgrading an already running InfraLens, stop the old process and relaunch through the Workforce launcher so that the new profile is loaded. Direct standalone starts need the same explicitly configured profile in `EXPLORER_DATABASES_JSON`. Do not put database credentials in source control.

### Organization-managed tenant catalog

An optional **local executable provider** supplies the tenant list and manages authorized connections. Install a trusted provider separately from the public Explorer repository, at `~/.config/infralens/tenant-provider` (the legacy `~/.config/localstack-explorer/tenant-provider` also works) or set `EXPLORER_TENANT_PROVIDER` to its absolute path. Do not install providers from untrusted sources. Start Explorer normally and open Databases; search by tenant label, select, then Connect. No credential entry is required in the UI. The provider should use your existing organization-approved identity and network access. No remote session is opened during catalog discovery.

Provider protocol: `list` emits one JSON array of `{id,label,available,reason?}`. `connect <id>` emits one newline-terminated JSON object `{id,url}` with a TLS-required loopback PostgreSQL URL and remains running until stdin closes. Connection failures may emit a fixed safe `{error}` message; never include secrets. The provider must clean up its transport on EOF, SIGINT and SIGTERM. Explorer keeps credentials only in process memory, checks a read-only overview before returning a session token, closes the previous managed connection on switch, and expires idle sessions after five minutes. Lifecycle POST routes require an explicit same-origin request; database data remains GET-only and fixed-query. Provider installation and cloud access policy are external to this public project. Static profiles remain supported.

## Restricted managed sessions (pilot)

Managed providers use a separate query policy: 3s statement and 500ms lock timeouts, one executing query and one bounded waiting request, 60 requests per session, 2-minute idle and 15-minute absolute lease. Overview reads session metadata only, not table counts. Pages are ordered by ID and limited to 50 displayed rows, at most 20 pages; filtering is local to the visible page. Detail relations return at most 50 per category without exact totals. No polling, query retries or persistent data cache. Local configured profiles retain the original behavior; do not use them to bypass managed restrictions. Bounds reduce load but cannot guarantee zero database I/O or incremental AWS costs. No production authorization is implied. TLS require alone does not verify server identity. Review provider permissions, transport and query plans before rollout.

### Managed TLS identity (protocol v2)

Managed providers must return `{id,url,tlsHost}` where the URL remains loopback and uses sslmode=require as a transport marker. InfraLens upgrades the actual libpq connection to verify-full using tlsHost (an RDS DNS name), PGHOSTADDR=127.0.0.1 and the local, operator-approved CA bundle at ~/.config/infralens/rds-ca.pem (override EXPLORER_RDS_CA). No automatic download or fallback to require. Update both the provider and core together; old providers fail closed. Local static profiles are unchanged. This authenticates the remote database endpoint through the tunnel, not the IAM principal or SQL role's full privilege boundary.

### Security & Activity (managed sessions)

The local activity endpoint validates the session token and snapshots in-memory counters without touching the lease, executing SQL or calling the provider. The UI refreshes this local endpoint every five seconds only while a managed session is displayed. The rolling log contains at most 30 fixed operation labels, timings, outcomes and counts; no SQL, identifiers, record values, URLs or credentials. Query budget includes admitted requests; started/completed/failed counters describe core operations only. Rows include lookahead and repeat reads; bytes are successful psql stdout, not network bytes, storage reads or billable AWS usage. Provider preflight and AWS calls are excluded. Activity is discarded on session close; expiry detection clears the visible tenant records. IAM least privilege remains unverified. No telemetry or persistent log.

### Managed session read cache

Successful managed query results are cached in server RAM for the current lease only, keyed by profile and canonical generated SQL. Identical concurrent requests share one promise. Cache hits and shared requests do not consume the 60-query budget or increment database rows/bytes. Failures are not cached; an explicit retry can attempt a new read. No periodic refresh, stale revalidation or persistence. At most 60 successful entries and 32 MiB of serialized output (each query is already capped at 512 KiB); this is a payload limit, not a JS heap or OS swap guarantee. The cache is cleared on close, expiration, tenant change or provider exit; a new session reads fresh data. Previously read results may be stale, so managed Refresh is removed and the UI explains session reuse. HTTP responses remain no-store. Local configured profiles keep their original behavior. Tenant catalog metadata is cached for 15 minutes; explicit forced discovery can refresh it. The provider still verifies identity on a new connection. No cache of AWS secrets across sessions.

### Complete association CSV export (managed sessions)

The export contains exactly Azienda, Unita, JobTitle. Azienda is the configured tenant label, not a verified legal name. An explicit acknowledged download reads all active job-title associations via fixed read-only keyset queries of 500 rows plus one lookahead. No exact count, no auto-refresh, no server-side export file. The same 60-query session budget, single active query, 3-second statement timeout and TLS controls apply. Safety limits: 20,000 rows, 8 MiB CSV, 90-second export window. A failed or cancelled traversal never returns a partial file; the current bounded query may finish after cancellation. A successful export is cached in memory for the session, and identical pages use the existing query cache. The traversal is not a transaction-wide snapshot; concurrent data changes can affect completeness. CSV cells are escaped and formula-neutralized. Local saving requires authorization. The older cache-only endpoint is retained for compatibility. No AWS infrastructure modifications.

### Tenant access qualification

Unavailable tenants can be selected for an explicit metadata-only check, not connected. The installed provider must implement `inspect <id>` and return a fixed, sanitized report with `connectAllowed:false`. The app caches successful reports for 15 minutes per tenant, deduplicates identical checks, and allows one uncached inspection at a time with no active managed connection. No automatic checks or enablement; the runtime gate is separate. Provider-specific metadata requests may incur marginal API costs. A pass in the report is limited to the named metadata check, not proof of least privilege or rollout approval.

A provider can report a matching Platform NAT route and RDS ingress. This is metadata evidence only, not verified reachability or permission to connect. The connection gate is unchanged.

Managed connection requirements show the selected transport and reader-only authentication policy. Platform metadata success does not enable Connect. The security panel reports verified transaction mode separately from unverified IAM privileges; no application-credential fallback is supported.

### Restricted application reads (explicit opt-in)

A compatible private provider may advertise `application-readonly` for an explicitly authorized tenant. The UI and server require acknowledgment before opening a session; the provider must confirm the same mode. No fallback from a reader is attempted. Every managed query remains a fixed, bounded SELECT in an explicit read-only transaction, with TLS verification, query budget and session-local cache. The application credential can retain database write privileges, so this is not equivalent to a least-privilege reader. No authorization is granted by InfraLens and no tenant or infrastructure is modified by this change.

### Connection performance

Security & Activity shows measured connection timings from the local core and compatible provider (discovery, identity, transport, credential lookup, preflight, overview and total). The elapsed connection indicator does not poll AWS. The provider may reuse short-lived topology metadata, but verifies fresh RDS endpoint, jump availability, security-group ingress, identity and TLS. No credentials are cached on disk; query and session limits remain unchanged. Transport and credential lookup may overlap, so their times are not additive.

### Database workspace layout

The connected tenant header replaces the full catalog until Switch tenant is selected. Managed records remain the primary view, with page-local live filtering, an adjacent inspector on wide layouts and stacked details on mobile. Export, access diagnostics and session activity use collapsed disclosures; session expiry monitoring remains mounted. Remote tables omit unavailable exact relationship counts. No query budget, authorization, read-only, TLS or export policy is changed. Catalog refresh explicitly requests fresh metadata.

### Organization explorer (managed tenants)

Open Organization explorer and explicitly Load organization. The index reads minimal unit hierarchy, active job titles and explicit role/unit associations in 500-row keyset pages, with the existing query budget, TLS, read-only transaction, timeout and cache. Association queries are identical to full CSV export. Limits: 5,000 units, 5,000 titles and 20,000 links, plus the shared 60-read session limit. Pause/resume retains acquired data in browser memory until disconnect; no persistence. Coverage is tracked independently for each dataset; partial relation counts are lower bounds, single-unit/unassigned filters require complete association traversal. Tree and focused chart are paginated; missing parents and cycles remain visibly unresolved. Overview, role distribution, bidirectional details, associations and bounded matrix use only loaded data. No employee records or database changes. Multi-query traversal is not a consistent snapshot under concurrent changes. Quick browse remains available.

The tenant switcher stages the candidate until Confirm switch; cancel preserves current data and cache. Export is a direct toolbar action with a native modal dialog, authorization acknowledgement, and cancellation. Index loading and full export are mutually disabled in the workspace; a paused index can resume in the same session. Session status remains compact and warns on imminent idle expiry.

The focused organization chart provides zoom, fit and horizontal pan controls on a paged branch. Relationship mode isolates a single role or unit and its direct links instead of rendering a global hairball. These controls operate exclusively on the loaded index.
