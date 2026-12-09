<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-dark.svg">
    <img alt="LocalStack Explorer" src="public/brand/logo-light.svg" width="352">
  </picture>
  <h1>LocalStack Explorer</h1>
  <p><strong>Explore your local AWS resources.</strong></p>
  <p>Local-first · Read-only · No account required</p>
  <p><a href="https://github.com/daniele21/localstack-explorer/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/daniele21/localstack-explorer/actions/workflows/ci.yml/badge.svg"></a></p>
</div>

A minimal read-only local dashboard for LocalStack S3 and SQS. Runs independently of your app and Docker engine. No account, external service, Docker socket or database.

An independent community project, not affiliated with LocalStack or AWS.

## Quick start

Requirements: Node.js 22.12+ and pnpm. Start your existing LocalStack first (e.g. Colima with port 4566 published).

```bash
curl -sS http://127.0.0.1:4566/_localstack/health
pnpm install --frozen-lockfile
pnpm dev
```

Alternatively run `bash scripts/start.sh` to install, build and launch. Open http://127.0.0.1:8787. For a production build: `pnpm build && pnpm start`.

## Configuration

Set environment variables on the command line (no .env file loader).

| Variable | Default |
| --- | --- |
| LOCALSTACK_ENDPOINT | http://127.0.0.1:4566 |
| LOCALSTACK_REGION | us-east-1 |
| LOCALSTACK_ACCESS_KEY_ID | test |
| LOCALSTACK_SECRET_ACCESS_KEY | test |
| EXPLORER_PORT | 8787 |

Example: `LOCALSTACK_REGION=eu-west-1 pnpm dev`. Use the same region and local account credentials as your application. Only HTTP endpoints on 127.0.0.1 are allowed by design.

## Features

- S3: bucket list, prefix navigation, page-level name filter, recursive path search and storage summary, paginated objects, text/JSON preview with tree, copy and find (first 256 KiB), metadata, download, object versions and delete markers.
- SQS: paginated queue list, approximate counters, optional five-second refresh, all attributes including DLQ policy, manual snapshot of visible/in-flight/delayed messages (first 100 displayed). Uses LocalStack's [SQS developer API](https://docs.localstack.cloud/aws/services/sqs/), never the normal consuming ReceiveMessage API. If the endpoint is unsupported, the UI shows an error without falling back to consumption.
- Health: endpoint, edition, version and service states.

## Safety and limits

Loopback-only HTTP server, Host/origin and fetch-site checks, no CORS, explicit dummy credentials, no write API or cloud fallback. All object payloads are rendered as text and downloads are attachments. This is a local developer tool, not a multi-user server; do not expose it through a proxy or public tunnel. SQS snapshots may be expensive for very large queues; message inspection is manual, and the developer API may return all messages even though only 100 are displayed. Recursive search and storage totals are manual, paginated and cancellable. Totals cover current objects only, not historical versions; scan results may change during concurrent writes. At most 1,000 matching keys are displayed; counts continue across all pages. Download requests time out after two minutes. No sensitive payload is stored by Explorer.

## Development

```bash
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
```

The unit tests cover endpoint guards, message response normalization and URL encoding. Real integration requires your running LocalStack. For the first smoke test compare bucket/queue names and counts with awslocal, open a known JSON artifact, download it, and verify message counts do not change as a result of inspection (pause competing consumers if necessary). No setup or modification of your existing data is required.

## Brand assets

See [the visual identity guide](public/brand/README.md) for the SVG logo variants, app icon, favicon and palette.
