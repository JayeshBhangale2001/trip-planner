# Mosaic

A local notes workspace in the spirit of Obsidian, with trip planning kept as one module.

Notes stay on your computer. The browser opens an Obsidian-format folder (Chrome or Edge), reads and writes the files directly, and never uploads the vault. Trip plans still live in Postgres. An assistant connected over MCP can read and update a trip, and a field you have edited is not overwritten: the assistant's change becomes a suggestion you accept or reject.

One ASP.NET Core process serves the REST API, the MCP endpoint, the live-update hub, and the Angular app.

The Render service is still named `trip-planner`. The public URL and the `/mcp` endpoint are unchanged.

## What you can do

- Open a vault folder, or try the Himachal demo vault. Reopen a recent folder with one permission click. A zip or a folder upload opens read-only in browsers that cannot write to a local folder.
- Browse, create, rename, delete, and drag notes and folders.
- Edit Markdown with live preview or reading mode: properties, `[[wikilinks]]`, embeds, callouts, tables, and task lists that save back to the file.
- Open a JSON Canvas (`.canvas`) file, including the demo `Trip Board.canvas`, and edit it.
- Search the vault, jump with the quick switcher, follow backlinks, and look at the graph.
- Keep trips, days, stops, places, route options, and operator quotes. Sign in with the admin token, then mint a personal access token for each assistant.

Judgement calls and the gaps versus Obsidian are in [ASSUMPTIONS.md](ASSUMPTIONS.md).

## Local run

Docker Compose starts Postgres 17 and the app.

```bash
docker compose up --build
```

Open http://localhost:8080. The notes workspace does not need a token. Trips sign in with `dev-admin-token`.

The compose file sets:

| Variable | Value |
| --- | --- |
| `PORT` | `8080` |
| `ADMIN_TOKEN` | `dev-admin-token` |
| `DATABASE_URL` | `postgres://trip:trip@db:5432/trip_planner` |

`postgres://` URLs are converted to an Npgsql connection string on startup. A host without a dot (the Compose service name, or Render's internal host) uses SSL disabled. A public host uses SSL required unless the URL already has `sslmode`.

Migrations run on startup. The Himachal trip is inserted once; later startups leave it alone.

### Without Docker

Install the .NET 10 SDK, Node 22, and PostgreSQL 16 or 17.

```bash
export ADMIN_TOKEN=dev-admin-token
export DATABASE_URL='Host=localhost;Port=5432;Database=trip_planner;Username=trip;Password=trip;Ssl Mode=Disable'
dotnet run --project src/TripPlanner.Api
```

Build the UI first if `wwwroot` only has the placeholder page:

```bash
cd web/trip-planner-ui
npm ci
npm run build -- --configuration=production
```

`npm run build` copies `samples/demo-vault` into the Angular `public/` folder before `ng build`, so “Try the demo vault” can fetch it. Copy `web/trip-planner-ui/dist/trip-planner-ui/browser` onto `src/TripPlanner.Api/wwwroot`, or run the API with `ASPNETCORE_ENVIRONMENT=Development` after `npm run build`. In Development the API serves that `dist` folder directly.

```bash
dotnet test
cd web/trip-planner-ui && npm test
```

## Demo vault

`samples/demo-vault` is the Himachal 2027 Obsidian vault: day notes, place notes, and `Trip Board.canvas`. Six of the photos are included. The rest, including every `Attachments/canvas/` image, render as a placeholder. The enabled snippet `.obsidian/snippets/himachal-trip.css` is applied when that vault is open.

## Deploy on Render

`render.yaml` is unchanged. It defines both resources in Singapore on the free plan:

- Web service `trip-planner`, Docker, plan `free` (512 MB RAM).
- Postgres `trip-planner-db`, plan `free`.

The Docker build now copies `samples/` so the demo vault is inside the image. The service name, the health check, the database, and the environment variables are the same. No migration was added for this change.

Free-plan limits:

- The web service spins down after about 15 minutes without incoming traffic. The next request starts it again, which can take half a minute or more. A health check does not count as traffic, and an MCP client may need to retry that first call.
- Free Postgres expires 30 days after creation. It then stops accepting connections unless you upgrade it. There is a short grace period after expiry, then Render deletes the data. There are no backups, and a workspace can have only one free database. Change the database `plan` to `0.1c-256mb` before the 30 days are up if this trip should be kept.

The process is tuned for 512 MB: workstation GC (`DOTNET_gcServer=0`), concurrent GC off (`DOTNET_gcConcurrent=0`), and a 256 MiB heap cap (`DOTNET_GCHeapHardLimit=10000000`, which is hexadecimal bytes). The same GC settings are baked into the published app.

Apply the Blueprint from the Render dashboard. Render generates `ADMIN_TOKEN` and sets `DATABASE_URL` from the database. Copy `ADMIN_TOKEN` out of the service's environment to sign in to Trips. The service listens on `$PORT` and the health check is `/healthz`.

| Variable | Who sets it | Purpose |
| --- | --- | --- |
| `ADMIN_TOKEN` | Render `generateValue` | Bearer token for Trips and for minting personal access tokens |
| `DATABASE_URL` | `fromDatabase` `connectionString` | Postgres URL; the app converts `postgres://` itself |
| `PORT` | Render | HTTP port |
| `ASPNETCORE_ENVIRONMENT` | Blueprint, `Production` | Static files come from `wwwroot` |
| `DOTNET_gcServer` | Blueprint, `0` | Workstation GC instead of server GC |
| `DOTNET_gcConcurrent` | Blueprint, `0` | Non-concurrent GC, lower memory |
| `DOTNET_GCConserveMemory` | Blueprint, `9` | Collect more aggressively |
| `DOTNET_GCHeapHardLimit` | Blueprint, `10000000` | Heap cap of 256 MiB, hex bytes |

## Connect an assistant

The MCP endpoint is Streamable HTTP:

```text
https://<your-host>/mcp
```

Send `Authorization: Bearer <token>`. Use `ADMIN_TOKEN` while you are trying it, then mint a named token under **Tokens** (for example "Grok Bot") and use that. The raw token is shown once.

On the free web plan the service is asleep after 15 minutes of no requests. Wake it with a browser load or a `curl` to `/healthz`, then connect the assistant. If the first MCP call times out, send it again.

The server name is `trip-planner`. These tools are available:

`list_trips`, `get_trip`, `search`, `list_suggestions`, `create_trip`, `update_trip`, `add_day`, `update_day`, `add_stop`, `update_stop`, `reorder_stops`, `delete_stop`, `add_place`, `delete_place`, `add_route_option`, `add_package_quote`, `add_link`, `update_link`, `delete_link`, `add_note`, `delete_note`, `build_map_links`, `resolve_suggestion`.

Every write takes an `idempotency_key` (8–100 characters). Sending the same key and the same arguments again returns the original result and does not write a second time. A field you edited in the UI is left alone; the assistant gets `suggested` back and the proposal shows on the Suggestions tab.

### Grok

In Grok, add a remote MCP connector. The URL is `https://<host>/mcp`. Put the bearer token in the connector's authorization header (`Authorization: Bearer tpk_...`). Grok's remote MCP tool accepts an authorization value the same way.

### Cursor

Cursor Settings → MCP → add a remote server. URL `https://<host>/mcp`, header `Authorization: Bearer tpk_...`.

### ChatGPT

Settings → Connectors → create a connector with the same URL. This MVP authenticates with the bearer token. OAuth 2.1 (so ChatGPT can sign in without a pasted token) is the next step, described in [docs/ROADMAP.md](docs/ROADMAP.md).

A quick check from your machine:

```bash
curl -sS https://<host>/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Layout

```text
src/TripPlanner.Api                 host, REST, MCP, SignalR, wwwroot
src/TripPlanner.Domain              entities, field ownership, map-link builder
src/TripPlanner.Infrastructure      EF Core, Postgres, seed, write service
web/trip-planner-ui                 Angular 22 — Mosaic vault UI and Trips
samples/demo-vault                  Himachal Obsidian vault used by “Try the demo vault”
tests/TripPlanner.Tests             edit protection, idempotency, map split, seed
```

`dotnet build`, `dotnet test`, `npm test`, and `npm run build -- --configuration=production` are the checks that matter before a deploy.
