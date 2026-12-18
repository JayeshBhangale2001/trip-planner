# Shell parity matrix and offline durability (M11)

Two shells present the same vault: the desktop `workspace` and the
`mobile-shell` (narrow windows and the Capacitor app). This note records
how they line up, the shared contracts that keep them lined up, and how
unsaved work survives interruptions. `docs/INTERFACE.md` remains the
product-behaviour reference; this file is the cross-shell contract.

## Parity matrix

| Area | Desktop workspace | Mobile shell | Shared / notes |
| --- | --- | --- | --- |
| Per-user vaults | Server vaults list, create/rename/delete, switch via vault switcher; role from snapshot (`owner`/`editor`/`viewer`) | Same server vaults; drawer switcher | One `ServerDriver` per vault; `vaultId`, role and per-file revisions come from `/api/vault/snapshot`. Local folder/Welcome/zip vaults are device-only and never sync. |
| Sign-in and OAuth consent | Account sign-in (email + verification) or server token; account session refreshes silently | Same account flow; native refresh token kept in secure storage | `GET /api/session` returns `{name, isAdmin, account, accountId}`. `accountId` is the opaque server actor id (no email) used to isolate on-device drafts. MCP/OAuth consent is server-side per user (see `docs/CHATGPT.md`); shells only link to it. |
| Breadcrumbs / history | Breadcrumb folder browser per pane; back/forward across tab activations | Drawer + back stack; Android Back via Capacitor `backButton` | Both publish `/v/<vault>/<file>` routes; heading is a query param, so history entries stay deep-linkable. |
| Search | Palette (content + commands), explorer filter | Same palette, drawer search | Palette emits a bare path; shells normalize it (below). |
| Graphs | Vault/local graph tabs and panes | Graph view with tap-to-preview, long-press/new-tab to open | Graph emits `{path, newTab}`; both shells consume it via `normalizeOpenRequest`. |
| Maps | Explore World / content maps in pages and apps | Same components in the mobile shell | Leaflet with remote OpenStreetMap tiles (below). |
| Canvas / drawings | Canvas and drawing views per file tab | Same views full-screen | Canvas sync skips our own writes (`canvasSyncPlan`); gestures that only select/pan do not write (`gestureWrites`). |
| Reminders | Reminders panel, inbox due counts | Same panel and inbox | Server-side schedules; shells only render. |
| Sharing | Vault sharing dialog (invite/revoke, roles) | Same dialog | Server-enforced roles; viewer vaults are read-only in both shells. |
| Appearance | Theme tokens, page styles, per-device layout scope | Same tokens; layout scope is per-device | Vault-level styles editor is the foundation; pages themselves stay directly editable (no separate interactive copy). |
| Android Back / deep links | Browser back/forward | Capacitor `backButton`: in-app editors/apps consume Back first, then navigation pops | Deep links are `/v/<vault>/<file...>?heading=...` (+ `edit=1` on mobile); unknown routes redirect to the shell root. |

## Shared contracts (`lib/shell-contracts.ts`)

- **Routes.** `parseVaultRoutePaths` is the single reader of
  `/v/<vault>/<file...>` (the Angular `vaultMatcher` delegates to it) and
  `buildVaultRoute` is the single writer used by both shells'
  `publishUrl`/`openPath`. Round-tripping is unit-tested.
- **Open requests.** Graph views emit `{path, newTab}`, the palette a
  bare path, in-document links `{target, path?, heading?, newTab?}`.
  `normalizeOpenRequest` folds them into `VaultOpenRequest`
  (`{path, heading?, edit?, newTab?, target?}`) without resolving links —
  resolution stays with the shells, which know the file list.
- **Commands.** `ShellCommand` (`open-file` / `write-text` /
  `discard-draft`) is the intent vocabulary component hosts may emit.
  A durable draft replays as a `write-text` command carrying its base
  revision and stable idempotency key (`draftWriteCommand`).
- **Rollback.** The contracts are additive shapes, not a shell rewrite:
  no route, preference key or stored layout changed meaning in M11, so
  reverting the wiring restores the previous shells unchanged.

## Durable drafts and offline intents (`lib/draft-store.ts`)

- Before a server write is attempted, `VaultService.persistDraft`
  stores the intended text on this device under
  `mindspace-drafts:v1:<account>:<vault>`, with the server revision the
  text is based on and one idempotency key that survives edits of the
  same draft. The entry is removed only when the server acknowledges
  the write. Local folder/Welcome/zip vaults write straight to their
  driver and do not use server drafts.
- On vault reopen, `classifyDraftRestore` reconciles each draft:
  server already holds the text → drop the draft; base revision still
  current → replay the write (the server's `If-Match` check accepts or
  rejects it — never a blind overwrite); server moved on → the
  existing conflict banner (`Keep mine` / reload) decides, and the
  draft stays stored until then.
- **Isolation.** Draft keys include the stable `accountId` from
  `/api/session` (server-token sessions use their own bucket), so one
  account's drafts are invisible to another account, vault or device.
  Signing out clears the signed-out account's stored drafts
  deliberately (the sign-out guard still refuses unsaved in-memory
  work first); switching vaults/accounts cannot surface another
  account's draft text.
- **Quota exhaustion.** If the device store refuses a draft, the oldest
  other draft of the same account/vault is evicted and the write
  retried once; a second refusal surfaces a notice ("storage is full")
  and the server save is still attempted. Failure is never silent.

## APK packaging, limits and map tiles

- **Packaging.** `npm run android:sync` runs the production build and
  `npx cap sync android`, copying `dist/mindspace-ui/browser` (the
  Capacitor `webDir`) into the Android assets. Static component assets
  are the same lazy-loaded web chunks the browser serves — there is no
  separate component download at runtime, so the APK is self-contained
  for shell/component code. `android:debug` additionally assembles a
  debug APK.
- **Attachment/cache limits.** In-editor attachments are limited to
  4 MB (`attachFile`); folder/zip uploads are batched at 20 files /
  6,000,000 bytes per request (`uploadLocalFiles`). Server snapshots
  and deltas are the sync cache; the only other persistent client cache
  is the draft store above plus existing preferences (theme, tabs,
  bookmarks, last vault) in browser storage.
- **Map tiles.** Map views use Leaflet with remote tiles from
  `https://tile.openstreetmap.org/{z}/{x}/{y}.png`. Tiles are **not**
  packaged in the APK and are not cached for offline use: maps need a
  network connection, and offline areas show the map shell without
  imagery. Tile usage follows the OpenStreetMap tile policy (attribution
  shown in-map).

## Verified behaviour

Unit specs cover route parse/build round-trips, open-request
normalization, draft save/load/remove, account/vault isolation, quota
eviction + honest failure, corrupt-store tolerance, sign-out clearing
and restore classification. The `offline-drafts` Playwright spec proves
the end-to-end paths against a mock server: a write interrupted by the
network leaves a durable draft that survives a page reload (process
restart) and is replayed on reopen, while a server-side change in the
meantime surfaces the conflict banner and is not overwritten.
