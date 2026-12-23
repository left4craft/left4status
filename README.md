# Left4Status

An independent status page for Left4Craft. Four Paper servers, Velocity and Left4Bot push signed heartbeats to AWS. The monitor also checks the public Minecraft endpoint and web services. It has no dependency on the game panel, Redis, a log platform or a running Minecraft client.

**[AWS console setup](docs/CONSOLE.md)** · **[CloudWatch metrics and logs](docs/OBSERVABILITY.md)** · **[CLI deployment](docs/DEPLOY.md)** · **[Find and retire the old AWS resources](docs/CLEANUP.md)**

The new stack starts with empty history. Discord webhook alerts default to off. Left4Bot runs separately and can report its status with alerts disabled.

## Left4Bot

1. Generate a dedicated random 64-character hex key. Store it as a SecureString at `/left4status-v3/plugins/left4bot` in the stack's AWS region. Substitute the stack name if it differs.
2. Deploy Left4Status. In the bot's environment set `LEFT4STATUS_HEARTBEAT_URL` to the full `HeartbeatEndpoint` stack output and `LEFT4STATUS_SECRET` to the same literal key. The bot discovers `ApiUrl` from the site's `/status-config.json` unless `LEFT4STATUS_API_URL` is set.
3. Restart the bot. Check `v1/services/left4bot` on the read API or open `/services/left4bot/` on the website after the next minute's evaluation. The bot has uptime history, incidents and a CloudWatch `Ready` metric. Game charts are limited to Minecraft servers.

The bot signs only `version: 1`, `server: "left4bot"`, `timestamp` and `state` on the shared heartbeat endpoint. It reports Discord readiness independently of the Minecraft status shown in its presence. Before the first signed sample its state is unknown. After that, two consecutive evaluations with an expired heartbeat, a Discord disconnect (`stalled`) or a shutdown (`stopped`) confirm an outage. Recovery requires two evaluations with distinct fresh `ready` heartbeats. Loss of connectivity to ingestion can also cause a bot outage indication.

## Private job checks

Scheduled jobs can report to Left4Status and alert a private Discord channel. Nothing about them appears on the website or in the read API. The feature is off until the SecureString `/left4status-v3/jobs` exists.

```json
{
  "webhook": "https://discord.com/api/webhooks/...",
  "jobs": {
    "example": { "name": "Example job", "token": "64 lowercase hex characters", "hours": 12 }
  }
}
```

Each job sends an empty POST to the `JobEndpoint` stack output followed by its token, and adds `/fail` if it failed. The monitor checks every minute. It mentions everyone when a job fails or has not succeeded within its `hours`, and posts without a mention when the job recovers. The public alerts switch does not affect these messages. Allow five minutes for parameter changes to take effect.

## Develop locally

Use Node 24, pnpm 10.33.2 and Java 25. The Gradle wrapper is included. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the printed local URL. Development uses labelled generated fixtures unless you set `VITE_API_URL` to the read Lambda URL with a trailing slash. Production reads `/status-config.json` written during deployment. Missing configuration or stale readings display unknown status.

```sh
pnpm check
pnpm test
pnpm bundle
pnpm build
pnpm exec playwright install chromium
pnpm e2e
./plugins/gradlew -p plugins build
sam validate --lint --region ca-central-1 --template-file infrastructure/template.yaml
```

The browser tests use a local production server and stub API calls. For the storage test, run DynamoDB Local on loopback port 8765. With Docker, start `docker run --rm -p 127.0.0.1:8765:8000 amazon/dynamodb-local` in another terminal. Then run `pnpm exec vitest run apps/backend/tests`. The suite uses temporary table names and a fake Discord destination. Stop the temporary container when finished.

## Code map

| Path | Purpose |
| --- | --- |
| [config/services.ts](config/services.ts) | Public hostname and port, fixed service IDs, website targets |
| [apps/web](apps/web) | React overview and service pages, uptime bars and metric charts |
| [packages/contracts](packages/contracts) | Heartbeat schema, API types and uptime denominator |
| [packages/health](packages/health) | Pure evaluation and aggregation functions |
| [apps/backend/src](apps/backend/src) | Four Node 24 Lambda handlers and the operator CLI |
| [plugins](plugins) | Java 25 heartbeat library and Paper / Velocity entry points |
| [infrastructure](infrastructure) | CloudFormation bootstrap and SAM application |
| [GitHub Actions](.github/workflows/status.yml) | Build, tests, JARs, deployment and API check |

## Data flow

1. Each server and the bot send a signed UTF-8 JSON POST every 30 seconds to `/v1/heartbeat` on the ingestion URL. The signature is lowercase hexadecimal HMAC-SHA256 of the exact body in `X-Left4Status-Signature`. Times are Unix milliseconds. Ingestion rejects clock skew over 60 seconds, unknown IDs, invalid payloads and non-increasing timestamps. Each sender signs with its own key, drops failed requests and tries the next sample with fresh data.
2. Every minute the monitor reads the latest samples, pings the configured public Java server address, and checks websites for HTTP success after redirects. A server-list response cannot verify a full player login. Velocity also checks each registered backend in parallel. Paper collects one-minute TPS, MSPT and player count on the game thread. The independent sender marks samples older than 20 seconds stalled. Shutdown notifications are best effort.
3. Heartbeats expire after 90 seconds. For Minecraft servers a missing heartbeat alone means unknown. Two failed checks, explicit stopped or stalled reports, or negative Velocity reachability checks confirm an outage. The first unconfirmed failure does not trigger Discord. Three consecutive readings below 18 or 15 TPS mark degraded or severe performance. Two healthy readings clear a confirmed failure. Maintenance and manual incidents take priority. The UI stops trusting a snapshot after 150 seconds.
4. A DynamoDB transaction writes the current evaluation, public snapshot, UTC day counts, five-minute averages and grouped changes. Conditional writes prevent double counting a minute. Days with no samples have no uptime percentage. Uptime counts degraded service as available and excludes maintenance, unknown and unobserved minutes. Daily totals and event history persist. The API exposes 90 days and DynamoDB expires hourly metric chunks after 91 days. A missed aggregation can leave a graph gap.
5. Inserted change events trigger Discord through DynamoDB Streams. Delivery uses a short lease, retry limits and a sent marker. Delivery is best effort. If Discord accepts a message immediately before a Lambda failure, it may appear twice. Changes during disabled alerts are still visible on the website.

## Read API

The stack output `ApiUrl` includes a trailing slash. All read routes are public JSON with CORS enabled. No player identifiers, plugin keys, or raw console logs are published.

| GET path | Result |
| --- | --- |
| `v1/status` | `{at, services}` with evaluated states, optional players, TPS and MSPT |
| `v1/services/hub` | Single snapshot entry and its evaluation time |
| `v1/history` | Up to 90 UTC days per service with minute counts by state |
| `v1/metrics/survival?days=7` | Arrays of time, players, TPS and MSPT. Allowed ranges are 1, 7, 30 and 90 days |
| `v1/incidents` | Latest 30 grouped changes, newest first |
| `v1/maintenance` | Active and future operator notices including manual incidents |

Clients should check `at` before using any state. Left4Bot uses the `proxy` entry in `v1/status` for the network state and player total. Its own Discord connection appears separately as `left4bot`.
