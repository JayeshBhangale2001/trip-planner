# Mindspace

A vault of Markdown notes and JSON Canvas files. The browser is the editor. The same files live in Postgres, so an assistant connected to `/mcp` can read and write them, and the open note refreshes.

One ASP.NET Core process serves the REST API, the MCP endpoint, and the Angular app. You can keep any number of server vaults and switch between them. The Render service in `render.yaml` is `mindspace-vault`.

## What you can do

- Sign in with `ADMIN_TOKEN` or a personal access token and open a server vault. That vault is one an MCP client can edit.
- Create, rename, switch, and delete server vaults. The switcher is at the bottom of the sidebar. Delete asks you to confirm.
- Upload a folder or a set of files into the open vault, or into a subfolder. Drag a folder onto the file explorer. Name clashes can be skipped, overwritten, or kept as a second file. `.obsidian/` and `.trash/` are left out unless you include them.
- Open a folder on this computer (Chrome or Edge), try the Welcome vault in the tab, or open a zip.
- Copy a local vault onto the server, import a zip into a server vault, or export a vault as a zip.
- Edit Markdown in live preview or reading view, open a `.canvas` file, search, and use the graph or a mind map.

Judgement calls are in [ASSUMPTIONS.md](ASSUMPTIONS.md).

## Graph filters and canvas navigation

Global and local graphs share saved per-vault filters and color Groups. Spaces mean AND, `OR` (any case) means either side, parentheses group terms, and a leading `-` excludes a term or group. AND binds before OR. Use quotes for phrases. For example:

```text
(tag:#trip OR tag:#work) path:Notes -draft
```

`tag:travel` includes nested tags such as `travel/himachal`. `path:"My Folder"` searches paths, `file:name` searches filenames, and `content:` / `line:` search body text. Bare words search filenames or body. Matching ignores case. The Filters panel includes syntax help, a matching-node count and hints for invalid queries. Groups use the same queries; the first matching row supplies the node color.

Drag empty canvas background to pan. On desktop, Shift+drag selects a box; Space+drag or middle-mouse drag pans over cards. Wheel/trackpad scroll pans, and Ctrl/Cmd+wheel zooms around the pointer. On touch screens, drag empty space with one finger or pinch with two fingers to zoom around their midpoint. In mobile Edit mode, dragging a card moves it and tapping opens its sheet. Panning preserves selection.

[Desktop graph](docs/screenshots/graph-desktop.png) · [Mobile graph](docs/screenshots/graph-mobile.png) · [Desktop canvas](docs/screenshots/canvas-desktop.png) · [Mobile canvas](docs/screenshots/canvas-mobile.png)

## Visual page editor

Notes open as visual blocks on desktop and in the Android app. Type `/` or choose **+ Insert** to search 61 commands: headings, lists/tasks, tables, callouts/toggles, media, page links and embeds, templates, math, diagrams, columns, styling and more. Selection formatting and Block actions work with mouse, keyboard and touch. Source mode keeps raw Markdown accessible.

Notes remain `.md`; rich formatting uses restricted HTML. [Editor controls, compatibility and Android verification](docs/EDITOR.md) · [Desktop screenshot](docs/screenshots/visual-desktop.png) · [Mobile screenshot](docs/screenshots/visual-mobile.png).

## Local run

Docker Compose starts Postgres 17 and the app.

```bash
docker compose up --build
```

Open http://localhost:8080. The first screen asks for the server token. Compose sets it to `dev-admin-token`.

| Variable | Value |
| --- | --- |
| `PORT` | `8080` |
| `ADMIN_TOKEN` | `dev-admin-token` |
| `DATABASE_URL` | `postgres://mindspace:mindspace@db:5432/mindspace` |

`postgres://` URLs are converted to an Npgsql connection string on startup. A host without a dot uses SSL disabled. A public host uses SSL required unless the URL already has `sslmode`.

On startup the app creates the vault tables if they are missing and seeds the **Mindspace** vault from `samples/welcome-vault` when that vault has no files yet. A vault row left under the previous product name is renamed to Mindspace and its notes are kept.

### Without Docker

Install the .NET 10 SDK, Node 22, and PostgreSQL 16 or 17.

```bash
export ADMIN_TOKEN=dev-admin-token
export DATABASE_URL='Host=localhost;Port=5432;Database=mindspace;Username=mindspace;Password=mindspace;Ssl Mode=Disable'
dotnet run --project src/Mindspace.Api
```

Build the UI first if `wwwroot` only has the placeholder page:

```bash
cd web/mindspace-ui
npm ci
npm run build -- --configuration=production
```

`npm run build` copies `samples/welcome-vault` into the Angular `public/` folder so "Try the Welcome vault" can fetch it. Copy `web/mindspace-ui/dist/mindspace-ui/browser` onto `src/Mindspace.Api/wwwroot`, or run the API with `ASPNETCORE_ENVIRONMENT=Development` after `npm run build`. In Development the API serves that `dist` folder directly.

```bash
dotnet test
cd web/mindspace-ui && npm test
```

## Android

The phone app wraps this UI with Capacitor. It is a debug-signed APK for sideloading, not a Play Store build.

On a phone, or in a window narrower than 768px, Mindspace uses a separate layout: a setup screen for the server URL and access token, a home page, a page drawer, and a bottom navigation bar. A wider browser window keeps the desktop workspace. The installed app stores the token in the Android keystore. The default server is `https://mindspace-vault.onrender.com`.

The API allows the Capacitor origins (`https://localhost`, `http://localhost`, `capacitor://localhost`) and still requires the bearer token. Deploy this server change before expecting the APK to reach the public site.

GitHub Actions builds `mindspace.apk` on pull requests and on `main`. Pushes to `main` also attach it to a release tagged `mobile-v<run_number>`.

To build it locally:

```bash
cd web/mindspace-ui
npm ci
npm run android:debug
```

The APK is `web/mindspace-ui/android/app/build/outputs/apk/debug/app-debug.apk`. Copy it to the phone and allow installs from unknown apps. The first screen asks for the server URL and the access token (`ADMIN_TOKEN` or a personal token).

`npm test` is the UI unit suite. `npm run test:mobile` runs the phone-size Playwright checks.

## Server vaults

The web app stores the token in `localStorage` under `mindspace-token`. A token saved by the previous UI is copied across on the first visit. Writes send `If-Match` with the file revision. If something else changed the file while you were typing, the status bar offers **Reload** or **Keep mine**. An open note picks up changes for that vault about every 2.5 seconds.

The address of a vault is `/v/{vault}` and a note is `/v/{vault}/path/to/note.md`.

| Action | REST |
| --- | --- |
| List | `GET /api/vaults` |
| Create | `POST /api/vaults` with `{ "name", "template": "empty" or "welcome" }` |
| Rename | `POST /api/vaults/rename` with `{ "from", "to" }` |
| Delete | `DELETE /api/vaults?name=&confirm=true` |
| Upload | `POST /api/vault/files` |

`POST /api/vault/files` accepts `vault`, `folder`, `conflict` (`skip`, `overwrite`, or `keep`), `includeHidden`, and `files`. Each file is `{ "path", "text" }` or `{ "path", "base64" }`. One request allows 80 files and 8 MB of file bytes. A note is limited to 1.5 MB and an attachment to 4 MB. Zip import (`POST /api/vault/import`) is limited to 32 MB. Pass `includeHidden=true` to keep `.obsidian/` and `.trash/`.

Personal access tokens are minted with the admin token:

```bash
curl -sS -X POST https://<host>/api/tokens \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Grok"}'
```

The raw `msk_…` value is returned once. Tokens already in the database keep working. Revoke with `DELETE /api/tokens/{id}`.

## Welcome vault

`samples/welcome-vault` is what the server seeds into an empty **Mindspace** vault, and what "Try the Welcome vault" opens.

## Deploy on Render

`render.yaml` defines a web service `mindspace-vault` and a database resource `mindspace-db-new`, both in Singapore on the free plan. `ADMIN_TOKEN` is not generated by the file. You set it when the service is created. `DATABASE_URL` comes from `mindspace-db-new`.

Current status (18 Dec 2026): the earlier `mindspace-db` free Postgres expired/suspended and its hostname stopped resolving, which failed deploys at startup (exit 139, DNS failure in `VaultSchema.EnsureAsync`). The `trip-planner` service's `DATABASE_URL` was switched in the dashboard to `mindspace-db-new` and that deploy went Live on the empty new database (schema auto-created; old rows/users were not carried over). This Blueprint change is not synced yet: preview it in the Render dashboard and sync manually only after confirming which database each service's `DATABASE_URL` will resolve to, so a sync cannot point a service back at the dead database. Delete the old database only after a fresh account has signed in successfully against `mindspace-db-new`.

Keep the notes that are already in Postgres:

1. In the Render dashboard, rename the existing Postgres instance to `mindspace-db-new`. Do this before the first Blueprint sync. The file matches the database by that name. Syncing first would try to create a second database, and a free workspace can only have one.
2. Leave the Postgres database name and user as they already are. Render does not let those change, and this file does not set them.
3. Create the Blueprint (or sync it). When Render asks for `ADMIN_TOKEN`, paste the same value the previous web service uses.
4. Confirm `DATABASE_URL` on `mindspace-vault` is the internal connection string of `mindspace-db-new`.
5. Open the new service, check `/healthz`, then sign in. The default vault should show the notes that were already stored. The startup migration renames the previous default vault to **Mindspace** without rewriting the files.
6. After the new service is healthy, suspend the previous web service. Do not delete the database.

If you would rather create a brand-new database and copy the bytes:

1. From a machine that can reach the existing database, `pg_dump --format=custom --no-owner --no-acl` the current database to a file.
2. Create `mindspace-db-new` from the Blueprint only after the free-plan limit allows a second database, or after the old database has been removed. A free workspace cannot hold two free Postgres instances.
3. `pg_restore --no-owner --no-acl` into the new database.
4. Set `ADMIN_TOKEN` on `mindspace-vault` to the same value as the previous service, and point `DATABASE_URL` at the new internal connection string.

The service listens on `$PORT`. The health check is `/healthz`.

| Variable | Who sets it | Purpose |
| --- | --- | --- |
| `ADMIN_TOKEN` | You, at Blueprint create (`sync: false`) | Bearer token for the web app, MCP, and minting personal tokens |
| `DATABASE_URL` | `fromDatabase` `connectionString` | Postgres URL for the vaults |
| `PORT` | Render | HTTP port |
| `ASPNETCORE_ENVIRONMENT` | Blueprint, `Production` | Static files come from `wwwroot` |
| `DOTNET_gcServer` | Blueprint, `0` | Workstation GC |
| `DOTNET_gcConcurrent` | Blueprint, `0` | Non-concurrent GC |
| `DOTNET_GCConserveMemory` | Blueprint, `9` | Collect more aggressively |
| `DOTNET_GCHeapHardLimit` | Blueprint, `10000000` | Heap cap of 256 MiB, hex bytes |

Free-plan limits still apply: the web service sleeps after about 15 minutes without traffic, and free Postgres expires 30 days after it was created unless the plan is raised.

## Connect an assistant

The MCP endpoint is Streamable HTTP at `https://<your-host>/mcp`. **ChatGPT uses per-user OAuth account linking**, vault consent, scoped access and revocable rotating credentials. See [ChatGPT setup and the complete 51-tool coverage guide](docs/CHATGPT.md). Manual MCP clients can continue to send `Authorization: Bearer <token>` for their supported token type.

The server name is `mindspace`. Tools:

`list_vaults`, `create_vault`, `rename_vault`, `delete_vault`, `import_files`, `list_files`, `read_note`, `create_note`, `write_note`, `append_to_note`, `edit_note`, `rename_note`, `delete_note`, `create_folder`, `search`, `get_backlinks`, `list_tags`, `read_canvas`, `write_canvas`, `add_canvas_nodes`, `add_canvas_edges`, `get_daily_note`.

Omit `vault` to use **Mindspace**. `delete_vault` does nothing unless `confirm` is true. `import_files` takes a JSON array of `{path, content}` or `{path, base64}`.

```bash
curl -sS https://<host>/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Use the same remote MCP URL in supported clients. ChatGPT discovers OAuth from the endpoint; it does not use a custom pasted server-token header. Existing server-token clients retain legacy vault access. Refresh existing connections to discover the expanded file, database, sharing and account tools.

## Layout

```text
src/Mindspace.Api                 host, REST, MCP, wwwroot
src/Mindspace.Infrastructure      EF Core, Postgres, vault, tokens
web/mindspace-ui                  Angular
samples/welcome-vault             seeded into an empty Mindspace vault
tests/Mindspace.Tests             vault tools, MCP, SPA fallback
```

`dotnet build`, `dotnet test`, `npm test`, and `npm run build -- --configuration=production` are the checks that matter before a deploy.

### Workspace databases

Vaults act as independent workspaces. Create databases from the ribbon, mobile **+**, or `/database`; embed them using `/linked database`. Includes eight saved view layouts, typed properties, record pages/templates, relations/rollups, formulas, CSV import/export, and Markdown inline calculated fields. See [database and formula guide](docs/DATABASES.md) for syntax, storage and supported limits.

### Pages and database interface

The page editor and database views share a neutral document design on desktop and Capacitor, with light/dark themes, illustrated slash commands, block handles and record side peeks. See [the interface guide](docs/INTERFACE.md) for controls and screenshot regeneration.


### Connected React documents

Create a **connected page** on desktop or from the mobile New sheet. Native `.mindpage.json` pages support block writing, slash insertion, reactive formulas, controls, forms, buttons, rich database columns, declarative HTML and restricted JSX components. Synthetic India trip-builder and workout-logger examples are included in the Welcome vault. [Implementation and MCP guide](docs/connected-documents/README.md) · [Grid capability matrix](docs/connected-documents/GRID-CAPABILITIES.md).

Further implementation is tracked in one [implementation master plan](docs/plans/IMPLEMENTATION-MASTER.md), including advanced/runtime/grid/integration milestones and their acceptance gates.
