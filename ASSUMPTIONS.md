# Assumptions

Decisions for the Mindspace rename, folder upload, and multiple server vaults.

## Naming

- The product name is **Mindspace**. The default server vault is also named **Mindspace**.
- Project folders, namespaces, the Angular app, and the solution are `Mindspace.*` and `mindspace-ui`. The Docker entrypoint is `dotnet Mindspace.Api.dll`.
- The MCP server name is `mindspace`. The path stays `/mcp`. `ADMIN_TOKEN` and `DATABASE_URL` keep those names. New personal access tokens start with `msk_`. Tokens already stored still authenticate, including ones minted earlier.
- The GitHub repository name is not written into the app. The owner will rename the repository separately.
- A startup migration renames a vault row that still has the previous product name to **Mindspace**, and keeps every file on that row. If a vault named Mindspace already exists, the older row is renamed `Mindspace notes` (then `Mindspace notes 2`, and so on). The previous name has to appear in `VaultSchema.cs` for that update to find the row.
- The browser copies the previous `localStorage` token, theme, bookmarks, and tab list, and the previous IndexedDB of recent folders, into the Mindspace keys on first load. Those previous key names stay in `storage.ts`, `vault-db.ts`, and `index.html` so a returning browser does not lose its token or recent folders. Bookmark and tab keys that were stored for the previous default vault name are copied onto Mindspace.
- `render.yaml` names the web service `mindspace-vault` and the database `mindspace-db`. `databaseName` and `user` are omitted. Render treats both as immutable, and the Postgres that already holds the notes already has them. The first Blueprint sync has to happen after that database is renamed `mindspace-db` in the dashboard, or Render will try to create a second, empty database. A workspace on the free plan can only have one free Postgres database. `ADMIN_TOKEN` is `sync: false`, so it is typed in at create time and should be the same value the previous service used.
- No hostname is compiled into the app. Render assigns the public address from the service name.

## Vaults

- A vault is a named set of files in Postgres. The web app, REST API, and MCP tools all use the same rows.
- Omitting `vault` uses **Mindspace**, and creates that vault if it is missing. Any other name must already exist. `create_vault` and `POST /api/vaults` are how a new name is added. `template` is `empty` or `welcome`. Welcome copies `samples/welcome-vault`.
- Deleting a vault requires `confirm=true` on REST and `confirm: true` on the `delete_vault` tool. The call removes the vault, its files, and its change log. On the next boot, Mindspace is created again only when the database has no vaults left. Deleting Mindspace while another vault remains does not resurrect it.
- The browser route is `/v/{vault}` and `/v/{vault}/{file path}`. Polling calls `GET /api/vault/changes` with that vault's name, so a refresh never applies another vault's edits.
- The switcher sits at the bottom of the sidebar. Manage vaults can create, open, rename, delete, and export a zip.

## Upload

- Upload files and Upload folder send the current server vault a batch of paths. Dragging a folder onto the file explorer does the same. The destination folder field prefixes every path. A shared top folder from a directory picker is removed, so the uploaded vault's own folder name does not become an extra directory.
- `.obsidian/` and `.trash/` are skipped unless Include is checked. `.git/`, `node_modules/`, `__MACOSX/`, and `.DS_Store` are always skipped. Zip import uses the same rule. `includeHidden=true` on `POST /api/vault/import` keeps `.obsidian` and `.trash`.
- When a path already exists, the dialog asks for skip, overwrite, or keep both. Keep both inserts ` 1`, ` 2`, … before the extension. The same `conflict` values are accepted by `POST /api/vault/files` and the `import_files` tool. The default for an API call that omits `conflict` is skip.
- One bulk request allows 80 files and 8 MB of file bytes. The browser sends a larger folder as several requests and shows how many files are done. A single note is still limited to 1.5 MB and a single attachment to 4 MB. A zip import is limited to 32 MB.
- `import_files` takes `files_json`: an array of `{path, content}` or `{path, base64}`.

## What stayed the same

- Saves still send `If-Match`. A mismatch is 409, and the bar offers Reload or Keep mine.
- Open folder (Chrome or Edge), Open zip, and Try the Welcome vault still open a vault in the tab. Copy to the server and zip import into a server vault are unchanged in purpose.
- Daily notes, wikilinks, canvas, and mind map behave as they did before this rename. The graph is the force-directed view: global tab, local graph in the right sidebar, and per-vault display settings.
- The old planner tables are still dropped on Postgres startup if they are present. Vault rows are not part of that cleanup. Those table names remain in the startup SQL so a database that still has them can be cleaned without touching notes.
