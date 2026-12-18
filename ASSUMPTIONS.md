# Assumptions

Decisions for the Mindspace rename, folder upload, and multiple server vaults.

## Naming

- The product name is **Mindspace**. The default server vault is also named **Mindspace**.
- Project folders, namespaces, the Angular app, and the solution are `Mindspace.*` and `mindspace-ui`. The Docker entrypoint is `dotnet Mindspace.Api.dll`.
- The MCP server name is `mindspace`. The path stays `/mcp`. `ADMIN_TOKEN` and `DATABASE_URL` keep those names. New personal access tokens start with `msk_`. Tokens already stored still authenticate, including ones minted earlier.
- The GitHub repository name is not written into the app. The owner will rename the repository separately.
- A startup migration renames a vault row that still has the previous product name to **Mindspace**, and keeps every file on that row. If a vault named Mindspace already exists, the older row is renamed `Mindspace notes` (then `Mindspace notes 2`, and so on). The previous name has to appear in `VaultSchema.cs` for that update to find the row.
- The browser copies the previous `localStorage` token, theme, bookmarks, and tab list, and the previous IndexedDB of recent folders, into the Mindspace keys on first load. Those previous key names stay in `storage.ts`, `vault-db.ts`, and `index.html` so a returning browser does not lose its token or recent folders. Bookmark and tab keys that were stored for the previous default vault name are copied onto Mindspace.
- `render.yaml` names the web service `mindspace-vault` and the database `mindspace-db-new`. `databaseName` and `user` are omitted. Render treats both as immutable, and the Postgres that already holds the notes already has them. The first Blueprint sync has to happen after that database is renamed `mindspace-db-new` in the dashboard, or Render will try to create a second, empty database. (18 Dec 2026: the previous `mindspace-db` free instance expired/suspended and stopped resolving, so the Blueprint now names `mindspace-db-new`; the change still needs a previewed, manual Blueprint sync in the dashboard before it takes effect.) A workspace on the free plan can only have one free Postgres database. `ADMIN_TOKEN` is `sync: false`, so it is typed in at create time and should be the same value the previous service used.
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

## Visual polish

- The server-vault sentence is not pinned in the layout. The first time a server vault opens, it is a toast. Dismissing it stores `mindspace-hint-server=off`. The same sentence stays in Settings.
- Other vault notices (read-only zip, folder upload, save errors, and a server conflict) are toasts. A conflict toast keeps Reload and Keep mine until it is resolved. The welcome vault, zip, and folder-upload sentences auto-hide and stay hidden after that (`mindspace-hint-welcome`, `mindspace-hint-zip`, `mindspace-hint-folder`). Nothing is pinned above the tabs.
- Properties default to a one-line collapsible block at the top of the note. The open or closed state is `mindspace-properties-collapsed`. The block scrolls with the note. Settings → Properties is `inline`, `hidden`, or `sidebar` (`mindspace-properties-mode`). Sidebar puts the same editor in the right-hand Properties tab.
- Explorer actions are icon buttons. New note, new folder, refresh, and collapse all stay in the header. Upload files, upload folder, and sort sit in the `…` menu. Rename, delete, duplicate, copy path, reveal, open in new tab, and open to the right are on the right-click menu.
- Sidebars drag to resize (`mindspace-left-width`, `mindspace-right-width`). Focus mode hides the ribbon, sidebars, and status bar. The formatting toolbar is off until toggled (`mindspace-editor-toolbar`). Accent colour is `mindspace-accent`.
- Graph view and mind map were left to the other changes in flight. This pass does not edit those components.

## Canvas

JSON Canvas 1.0 is still the file format. `shape` on a node and `style` on an edge (`curve`, `straight`, `step`) are extra keys. Unknown keys are kept on `extra` and written back, so a file from Obsidian or Advanced Canvas round-trips. Arrow ends stay `none` or `arrow`.

A click that only selects a card, pans, or draws a selection box does not save. A save records the revision returned by PUT. The next poll treats that revision, or the same text while the save is in flight, as our own write and does not replace the open canvas. An edit from someone else still loads, and the pan, zoom, and selection stay where they were. The first open of a canvas still frames the cards.

Canvas features:

| Feature | Status |
| --- | --- |
| Text card, note from the vault, media, web link (iframe), group from the bottom-right dock | done |
| Drag a file from the explorer, or drop a file, onto the canvas | done |
| Double-click empty space to add a card | done |
| Drag a side handle to connect, or drop it on empty space to add a connected card | done |
| Edge labels, colours, and arrow ends (none, end, both) | done |
| Side-aware routing, plus straight and step paths as extra `style` | done |
| Preset colours and a custom colour | done |
| Eight resize handles | done |
| Multi-select with a marquee and shift-click | done |
| Moving a group moves the cards whose centres sit inside it | done |
| Group labels and image backgrounds (`cover`, `ratio`, `repeat`) | done |
| Align, distribute, arrange, and group the selection | done |
| Snap to a 20px grid (hold Alt to skip) | done |
| Zoom to fit, zoom to selection, reset zoom | done |
| Optional minimap | done |
| Pan with space-drag, middle mouse, trackpad, and wheel | done |
| Pinch and ctrl-wheel or cmd-wheel zoom | done |
| Copy, paste, and duplicate (Ctrl/Cmd+C, V, D) | done |
| Delete and Backspace | done |
| Undo and redo (Ctrl/Cmd+Z, Shift+Z, Y) | done |
| In-place Markdown editing on text cards | done |
| Embedded notes render from the live vault text and open here or in a new tab | done |
| Node menu: edit, convert a card to a note, open, zoom, duplicate, remove, background, ungroup | done |
| Find on the canvas (Ctrl/Cmd+F) highlights matching cards | done |
| Arrow keys move between cards | done |
| Locked canvas, and a read-only vault, block edits | done |
| Shapes (rectangle, rounded, pill, diamond) stored as `shape` | done |
| Presentation mode | done. Present walks groups, then the cards inside them, then loose cards, in reading order. The canvas goes full screen. Arrow keys, space, and the bar step through. Escape leaves. |
| Editing an embedded note inside the card | done. Edit, or double-click a note card, opens live preview in the card and saves to that note. |
| Routing that walks around other cards | done. An edge can use Around, which is an orthogonal A* path on a grid, next to curve, line, and step. |

## Android app

- The phone app is the same Angular UI inside a Capacitor Android shell. There is no iOS target and no Play Store listing. The APK is debug-signed so it can be installed locally.
- The phone layout is used when the window is narrower than 768px, or when the page is running in Capacitor, even if the WebView reports a wider width. At 768px and above in a browser, the existing Obsidian-style workspace is unchanged.
- The first launch of the installed app asks for a server URL and an access token. The URL defaults to `https://mindspace-vault.onrender.com`. Nothing is sent until Continue. The browser keeps using a relative `/api` until someone saves a different server from the phone setup.
- On Android the URL and token are stored with EncryptedSharedPreferences (Android Keystore), not in WebView `localStorage`. The browser still uses `localStorage` under `mindspace-token`, which is what the desktop app already did.
- API calls from the installed app use that absolute server. Calls for the bundled Welcome vault (`/welcome-vault/...`) stay inside the APK.
- The server allows cross-origin calls from `https://localhost`, `http://localhost`, `capacitor://localhost`, and the same hosts on any port, plus `127.0.0.1`. Any other origin is refused. Bearer authentication is unchanged: a missing or wrong token is still 401, including for those localhost origins. `X-Revision` is exposed so the app can keep conflict checks.
- The live Render service does not grow this CORS policy until this change is deployed. The APK is built against the new client, so it can reach the live API only after that deploy.
- The phone hides dotfiles such as `.obsidian/` in the page drawer. They are still in the vault and still visible on the desktop.
- Canvas on a phone starts read-only. Edit turns on dragging, the corner handle, edge dots, and the add button. A short tap in edit mode opens the card in a bottom sheet. Dragging a card moves it immediately in Edit mode; a short tap still opens its sheet. One finger on empty space pans and two fingers pinch, using pointer events.
- Graph and mind map use the same pinch and pan. A tap on a graph node or mind-map node opens the note. Mind-map nodes are at least 52px tall on a phone. Reparenting a mind-map node by dragging stays on the desktop, where a precise pointer is available.
- Android back closes a sheet or the page drawer first, then walks the page history, then leaves the app. The hardware back event is the Capacitor `backButton`.
- The GitHub workflow builds a debug APK on pull requests and on pushes to `main`, uploads it as an artifact, and on `main` also publishes it on a release tagged `mobile-v<run_number>`. The runner already has an Android SDK. The workflow installs platform 35 and build-tools 35 and 34 itself. `android-actions/setup-android` still asks for the removed `tools` package, so it is not used.
- App id is `app.mindspace.mobile`. The icon and splash are the four-colour mark from `favicon.svg` on `#1e1e1e`. Cleartext HTTP is allowed so a token can point at a local server; the default server is HTTPS.

## What stayed the same

- Saves still send `If-Match`. A mismatch is 409, and the bar offers Reload or Keep mine.
- Open folder (Chrome or Edge), Open zip, and Try the Welcome vault still open a vault in the tab. Copy to the server and zip import into a server vault are unchanged in purpose.
- Daily notes, wikilinks, canvas, and mind map behave as they did before this rename. The graph is the force-directed view: global tab, local graph in the right sidebar, and per-vault display settings.
- The old planner tables are still dropped on Postgres startup if they are present. Vault rows are not part of that cleanup. Those table names remain in the startup SQL so a database that still has them can be cleaned without touching notes.


## Graph queries and canvas navigation (November 2026)

- Existing work: global/local graphs already shared per-vault settings and had query/color Groups (first matching group wins). The old query tokenizer supported implicit AND, uppercase OR, basic negation and tag/path/file searches. This change extends that implementation rather than adding a second settings store.
- AND binds more tightly than OR: `tag:#trip OR tag:#work path:Notes -draft` means `tag:#trip OR (tag:#work AND path:Notes AND -draft)`. Use `(tag:#trip OR tag:#work) path:Notes -draft` to apply the path/exclusion to both alternatives. OR and operator names ignore case; explicit AND is not an operator (spaces are AND).
- All matching ignores case and uses literal substring matching, without regex or stemming. Bare terms match the basename (including its extension) or body, not parent directories or frontmatter. `file:` matches the basename; `path:` matches the full vault-relative path. Quoted phrases are contiguous text, with escaped quotes/backslashes supported.
- `content:` and `line:` both search body text. Markdown YAML frontmatter is excluded from body matching; tags continue to use the existing body/frontmatter tag index. Canvas nodes use the existing canvas text extraction. Attachments/unresolved targets have no body. `tag:travel` and `tag:#travel` match that exact tag and descendants such as `travel/himachal`, not `travelogue`.
- Empty graph filters match all otherwise eligible nodes; empty Groups color nothing. Unknown operators, empty operands/groups, unclosed quotes/parentheses and dangling OR/negation show an inline hint and match nothing. Invalid Groups are skipped. Counts describe the full filtered graph at the selected local depth, independent of the reveal animation. Local filtering retains the existing order: filter first, then traverse the local neighborhood.
- Filters and Groups keep the existing per-vault localStorage persistence and are shared by global/local views, including Capacitor. Existing size/count limits (400-character filter, 240-character Groups, 20 Groups) remain. First matching Group keeps priority.
- Desktop empty-background left-drag pans; Shift+background drag is additive box selection and Shift+card click toggles selection. Space+drag and middle-button drag pan over cards/edges, with pointer capture to continue outside the viewport. Wheel/trackpad deltas pan; Ctrl/Cmd+wheel (including trackpad pinch) zooms around the pointer. Card dragging and its existing snap/lock behavior remain.
- Mobile/Capacitor retains the existing View/Edit distinction. Empty-background drags pan in both modes; cards drag in Edit mode and taps open their existing sheet/action. Two-finger pinch uses viewport-relative coordinates so the world point at the moving pinch center stays anchored even below headers. Starting a pinch cancels any in-progress card move; lifting fingers does not open a sheet. Pointer cancellation rolls back edits.
- Navigation preserves selection and does not save canvas content. Dragging a background does not create cards; background double-click still creates a card when it is an intentional click sequence. Synthetic click/double-click events immediately following a pan/pinch are suppressed.
- No deployment or merge is part of this change. The Render site remains on `main` until the owner reviews and merges the PR. Screenshots use the bundled Welcome vault, with no server credentials or personal vault data.

## Image attachment previews

- PNG/JPG (including uppercase extensions and filenames containing spaces) and the other recognized image formats open in a shared image viewer on desktop and mobile. They are never loaded into the Markdown editor. Markdown and canvas keep their existing renderers.
- Image bytes use the existing vault driver and object URLs, so server authentication and local/zip vault access remain the same. Loading, successful decoding, read failures and damaged-image errors have explicit UI states; failed reads offer Retry. Previews fit the available width without stretching small images.

## Visual page editor (November 2026)

- The owner selected a complete page editor, Notion-style visual blocks, `.md` as canonical storage, and rich formatting stored as safe HTML where Markdown has no equivalent. Databases, real-time collaboration and sharing permissions are outside scope.
- The implementation uses open-source Tiptap/ProseMirror with matched locked versions. CodeMirror remains Source mode. A single 61-command catalog drives the visual editor on desktop and Capacitor; Source completion derives its applicable snippets from that catalog.
- The page-editor facade keeps existing callers (including embedded canvas notes) working. Visual and source editors register flush callbacks with the vault so property writes and mode switches save the active body first. Failed saves retain a session draft, not a durable offline store.
- Standard blocks use Markdown. Restricted HTML represents underline, typography/color/alignment, toggles and columns. Other readers may stack columns or render note-link syntax inside HTML differently. Existing files are not migrated or rewritten just by opening them.
- Existing callouts, Obsidian links/embeds, math, Mermaid, code fences, comments, footnotes and YAML are preserved through visual edits. Simple property updates patch only that key, preserving unrelated nested YAML. Unsupported/plugin blocks remain source content, not executable extensions.
- Tables intentionally have no merge-cell UI. New tables use GFM rows/columns and can be navigated, resized and reordered. Images have a width and caption; media uses the existing vault storage and 4 MB limit. Larger media uses a URL or file link.
- Slash insertion starts at a block boundary and is disabled in code. Search uses labels, descriptions and aliases. Menus support keyboard/touch; mobile uses a sheet above the keyboard. Modal dialogs retain the insertion bookmark and trap Tab focus.
- Android Markdown export and printing use an app-local Capacitor plugin, the native share sheet and Android print framework. No extra backend endpoint, database migration, or third-party hosted editor is required.
- Validation includes unit tests, desktop/mobile browser interactions, production build and actual APK compilation. Native device interactions are not claimed as tested: this workspace has no KVM and could not boot the software emulator within its disk budget. Keyboard/IME, Back, picker, sharing and printing need a physical-device smoke test; see docs/EDITOR.md.
- Deliver this upgrade in a separate PR stacked on #8. Leave both PRs unmerged for owner review and do not deploy the live Render service.

- Editor touch controls follow the existing `mobile-shell` platform class, including Capacitor WebViews reporting widths above 767px. A 900px browser simulation verifies the command sheet, 48px targets and stacked columns; it is not a physical-device test.

## Workspace databases and calculated fields (2026-11-17)

- The follow-up authorizes structured databases, views and formulas; collaboration remains excluded. Vault means workspace. Existing multi-vault APIs/storage are reused, with mobile access to vault management and draft-safe switching.
- This is a separate PR stacked on the visual editor PR (#9); do not merge or deploy before owner review.
- Databases are version-1 `*.database.json` files inside the vault. Row bodies remain independent `.md` pages; database property values are canonical in JSON, not duplicated into YAML. Record/page deletion is separate to prevent accidental loss.
- Provide table, board, list, gallery, calendar, timeline and chart views. Saved views live with the database and are shared by embeds. No cross-vault relations or collaboration. Relation links are directional and rollups ignore deleted row IDs.
- Use one bounded, safe expression interpreter for database formula properties and inline `{{= ... }}` calculations, with named `Field:: value` and `Field:: = expression` fields. Syntax is documented rather than represented as complete Notion Formula 2.0 compatibility.
- Metadata, formulas and rollups are read-only. Property types are fixed; removing a property retains its stored values in JSON for recovery. Named formula references require edits after renames. UTC dates avoid device timezone drift.
- CSV is value interchange; full-fidelity backup remains the existing vault ZIP. Whole-file revisions protect writes and unresolved drafts block workspace switching. No claim of Notion-scale datasets, automation, forms, external integrations, or complete feature parity.

## Notion-style interface (2026-11-18)

- Interpret the request as a comprehensive visual and interaction redesign of the existing page editor, command catalog and database layouts, preserving Markdown and vault semantics. No specific Notion release/reference was supplied; follow neutral document styling and common Notion interaction patterns rather than claiming pixel identity across all versions.
- Keep Mindspace branding, graph/canvas tools, source editing and the documented database/formula feature set. No Notion account/integration, collaboration or new data migration is introduced.
- Default new installations to light; retain saved light/dark choices. Migrate the previously shipped default purple accent to blue while retaining other custom accents and offering purple in settings.
- Close the desktop metadata sidebar by default, retain access through Page details, remove the repetitive server implementation toast, and display friendly page names without renaming underlying files.
- Desktop icons/covers patch existing frontmatter only after flushing the active editor. Use existing vault images or colors for covers; do not introduce remote asset dependencies.
- Put advanced database actions behind the three-dot menu, use a record side peek on desktop/full-screen mobile sheet, and keep all existing commands accessible through slash, keyboard and touch alternatives.
- Prepare a separate PR from main for owner review. The earlier instruction to merge applied to PRs #8–#10; this new redesign is not automatically merged or deployed.

## Link and breadcrumb navigation fixes

- The reported screenshot is the server-vault connection screen. Internal note links must navigate inside the connected workspace, preserving the vault and browser history rather than loading a new document.
- Relative Markdown links resolve from the current note; bare names retain vault-wide lookup. Folder breadcrumbs open a keyboard-accessible list of immediate children. The workspace breadcrumb opens the vault root.
- Saved server connections resume on reload; explicitly closing a workspace keeps the connection screen open until the user reconnects. Active tabs and heading URLs stay synchronized.


## Per-user ChatGPT and MCP coverage

- Preserve the shared Tandem account directory and account IDs. Mindspace hosts a dedicated OAuth delegation layer backed by its own Postgres table rather than modifying Tandem's signing keys, tokens or deployments. This adapts the earlier proposal to avoid coupling two production releases.
- One configured public client ID is reused for all users, with exact HTTPS redirect allowlists and authorization-code/S256 PKCE. Pre-registered clients match the existing Tandem setup; DCR/CIMD are not advertised.
- No vault is selected by default. Read scope is required; write and management remain separate and never override sharing roles. A newly created vault is added to the creating management grant; joining an invitation does not automatically expand it.
- Expose all existing saved-content/account API operations through MCP. Pages, blocks, covers and embeds retain Markdown/frontmatter; complete database definitions support every stored view/property/template feature. Browser-local navigation, themes and pointer state are not remote-controlled. Password/verification/initial consent remain real-user flows.
- Database/formula/inline-field behavior is shared with the frontend using a generated, bounded interpreter bundle, without a Node production dependency or CLR/network/filesystem access.
- Keep legacy server tokens separate and enforce server-administrator checks on token administration. Private account connections never receive administrator access.
- Leave runtime OAuth disabled until a canonical public URL and the actual ChatGPT callback are configured. Real production sign-in and ChatGPT linking require that deployment setup; synthetic tests do not assert they occurred.
- The connector regression uncovered during this work is fixed by measuring its rendered toolbar size. No canvas document schema or stored data changes.
- Shared-auth account offboarding is not yet pushed into this separate grant store. Document the need to revoke grants on account disable/deletion rather than claiming immediate directory-wide revocation.

## Blank canvas text cards

- Empty and whitespace-only text are valid JSON Canvas strings and must round-trip unchanged. Required IDs, file paths and URLs remain non-empty.
- The screenshot's message is also emitted for blank strings by the old frontend validator. The private board itself was not accessed; a synthetic board reproduces this cause on desktop and phone.
- New API/MCP writes must reject numeric, boolean, null, array and object card content rather than accepting any JSON scalar. This change does not rewrite stored vault files.

## Shared sign-in reliability

- The live auth service and Mindspace login proxy returned the expected 401 for a random nonexistent account during investigation; the user's credentials were neither requested nor tested.
- The precise earlier upstream failure was not recorded by the old silent catches. A 20-second proxy deadline is shorter than a free service's documented wake-up time, so use a bounded 90-second default and safe failure diagnostics rather than claiming a proven password/account failure.
- Do not automatically replay login, verification or refresh POSTs. Preserve caller cancellation, token audience boundaries and the existing account directory.


## Personal date reminders (November 2026)

- Reminders belong to the signed-in account, not all members of a vault. Account sign-in and a server vault are required; local-folder/demo vaults and legacy bearer tokens do not share a personal identity. Viewers may create personal reminders for readable pages without changing those pages. Delegated MCP mutations require `vault:write` and access to the approved vault.
- A page can have multiple reminders. Each is either an explicit local date/time or follows a Markdown frontmatter date property / a database record's date property ID. Date properties supply the date; the reminder supplies the local time and an optional advance offset. Missing/deleted files, records or fields produce a warning rather than notifications.
- Initial recurrence choices are once, daily, weekly, monthly and yearly in an explicit IANA time zone. Monthly/yearly repeats keep the original day (clamped for shorter months); DST gaps move to the first valid minute and fall-back occurs once at the later instant. Positive offsets notify before the occurrence. Missed recurring occurrences coalesce to the latest due occurrence; marking read is account-wide and does not stop future repeats.
- Delivery uses an in-app inbox across accessible vaults, optional browser notifications while the web app is open, and Capacitor local Android notifications while the app is closed. Browser background push/email/SMS and an always-on paid dispatch service are outside this change; no hosting costs are changed. Android timing is approximate under battery restrictions, not an alarm-clock guarantee.
- Android queues the next 64 events across vaults from up to 32 future occurrences per reminder and refreshes while the app is open. Reopen the app periodically for indefinite recurrence, edits from other devices/MCP, revoked vault access and new date values to reach the offline queue. Offline devices cannot receive immediate cancellation from another device. Signing out on this device cancels its queued Mindspace reminders.
- A vault allows 200 reminders per account. Reminders live in an additive server database table; they are personal account settings and are not included in vault ZIP exports. Deleting a vault cascades reminders; deleting a page leaves a repairable reminder warning. Moving or renaming a page/folder updates reminder paths in the same save.


## MCP catalog compatibility (November 2026)

- The supplied plugin screenshot shows a connected OAuth account and a failing **Refresh tools** action. Production logs show the OpenAI client completing `server/discover` and `tools/list`; this does not prove that ChatGPT accepted the catalog afterward.
- Tests reproduced a protocol-dependent catalog: SDK 2.4 publishes natural array/scalar/boolean schemas to July 2026 clients and object wrappers to legacy clients. Use stable object output schemas and result envelopes across both versions, preserving the existing legacy shapes. The profile remains a top-level object with the documented optional display fields.
- This is a compatibility fix based on reproduced wire differences and a confirmed profile-schema inconsistency. ChatGPT's internal refresh error is unavailable here, so the exact cause of its failed import and successful recovery remain unconfirmed until the owner retries against the deployed fix. Keep the existing plugin identity, OAuth client, selected vaults and permissions.

## Content maps, HTML and drawings

- HTML imports are interactive snapshots. They run scripts in an opaque-origin iframe with `allow-scripts` only, a restrictive CSP, no forms, frames or fetch, and HTTPS/data images. Native databases remain authoritative; editing a database does not rewrite an imported HTML snapshot.
- Content maps derive sections, paragraphs, tasks, tables and saved database views locally. `![[Database.database.json#view:ID]]` selects a saved view. Single-click opens complete source content; explicit links still navigate. Derived nodes cannot rewrite Markdown structure.
- Saved maps use version-1 `.mindmap.json` with per-source revision and digest. Applying a proposal saves a separate map and requires unchanged source versions. Source paths are confined to the selected vault.
- Excalidraw is loaded on demand, without collaboration, with bundled local fonts for the APK. Mermaid conversion runs locally in a bounded Node subprocess in the existing backend service.
- Optional AI is explicitly requested and previewed. Each account enters its own OpenAI key privately in the application; keys are encrypted with AES-GCM and subject-bound associated data using a persistent 32-byte `AI_MASTER_KEY`. MCP cannot set/read keys. The model is `gpt-6-luna`, Responses `store:false`, no retries, at most 24,000 source characters and 8,192 output tokens; up to 100 proposed nodes and 20 atomic daily attempts per account. Failed provider requests count as attempts.
- Local extraction defaults to 300 nodes and 50 records per database branch. Linked instruction previews stay within the vault. Source notes and workout prescriptions are not rewritten by AI.
- The architecture library is a separate private vault, created only after the application release is verified. Its inventories describe actual SQL storage, external identity and vault-file formats separately.

- Native drawing regression coverage also runs against the optimized production build. React CommonJS lazy imports must normalize their default/namespace exports, since the development server's interop behavior differs from production bundling.
- Large map operations have a separate bounded 64 MB/six-second interpreter budget and cached database/source work; ordinary formula operations keep their previous limits. The architecture workspace itself is used to verify build and validation under these bounds.

## Gym workspace audit (20 November 2026)

- Audit the 54-file Personal workspace snapshot exported through the owner's connected MCP, at desktop 1440×1000 and mobile 360×800. Keep the export, real workout screenshots and reminder details outside the repository; use synthetic fixtures for public PR screenshots and tests.
- Exercise editing, rebuilding, sharing and deletion against disposable in-memory API fixtures. No audit mutation should change the owner's live content, memberships, OAuth grants, AI key or notification schedule.
- Rebuilding a curated/AI map creates a sibling copy; rebuilding a local map preserves its current folder. Stale record cards resolve the latest record by stable ID without silently rewriting the saved hierarchy. Deleted records keep the existing unavailable message.
- Account-based mobile settings may reconnect to the same server without a separate server token. Switching servers still requires credentials for that server.
- Record workout data contradictions as data review findings instead of guessing the intended exercise prescription. Stale map structure is expected after source edits; raw JSON in its content cards is an application defect.
- Browser checks use Chromium and the shared Angular UI. The original authenticated browser tab and a physical Android device are unavailable; APK CI validates packaging, not device-only notifications or hardware touch behavior. This audit PR remains open for review.

## Reading modes, table links and connected-document roadmap

- Existing file tabs start in Read, including restored sessions. Explicit editing is per open tab; new documents created through New commands start ready to author. Source remains viewable in a read-only vault. Images, HTML and generic attachments keep their native viewers; HTML interaction does not grant file-write access.
- Read is a document viewing mode, not a replacement for account permissions. Metadata and direct database/canvas/drawing edits are gated. Pending edits must flush before a mode change; a failed save keeps the editor/draft visible. Native HTML remains sandboxed.
- A GFM table must protect the alias separator in `[[path|label]]` before tokenization. The visual parser normalizes table aliases; reading and link indexing also support escaped table aliases. The Explore World tables were repaired in place with compatible Markdown links, preserving their distances and surrounding content.
- The Coda/AG Grid/React proposal in docs/plans/INTERACTIVE-DOCUMENTS.md is a separate phased roadmap. It does not claim full product parity, authorize purchases, discard Markdown, run arbitrary JSX in the main app context, or include collaboration.

## Connected-document implementation (21 November 2026)

- “Implement the plan” authorizes extending PR #26 with working connected-document capabilities. It does not authorize buying AG Grid Enterprise or replacing existing user files. Keep the PR reviewable and unmerged unless explicitly told to merge this PR.
- Introduce native version-1 `.mindpage.json` pages and a React document surface in the Angular shell. Legacy formats remain authoritative. No automatic migration of user vaults.
- Use bounded formulas instead of executing arbitrary JavaScript. Custom components initially support restricted declarative JSX rendered as React elements; HTML blocks use declarative property/input/action bindings and stripped scripts. Full executable JSX/JavaScript is outside this release's runtime boundary.
- Actions are atomic within one document or one bound database, with revision checks and the last 100 retry keys. Cross-file transactions and indefinite exactly-once delivery are not claimed.
- Table layouts have an explicit scope per view: saved with the shared view by default in a writable vault, or this-device-only in browser local storage when the user chooses it (always device-only when read-only/not writable). Switching scope carries the visible layout into the new store; a personal override can be reset to reveal the shared layout. Large visible tables default to the Community grid adapter at 500 rows, unless an explicit preference exists.
- Map tiles use Leaflet/OpenStreetMap with attribution and network fallback; no paid mapping service, bulk tile download or private-data upload is added.
- Synthetic Welcome-vault examples demonstrate the native India trip builder and gym logger. Do not rewrite the owner's live Explore World or gym content during code testing.
- Full shell migration, unrestricted execution, optional automations/Packs, and a future rebuildable query index remain gated milestones, not prerequisites to ship the compatible document surface.

## Sequential advanced implementation (21 November 2026)

- The owner explicitly authorized merging PR #26; merged the verified head as `4916679`. Subsequent milestones remain reviewable PRs.
- `docs/plans/IMPLEMENTATION-MASTER.md` is the only forward implementation ledger; historical design/status notes link to it. Advanced work proceeds in dependency order without repeatedly asking routine implementation questions.
- M1 conditions/input constraints are presentation/form contracts, not substitutes for vault authorization or universal database-property constraints. Form-bound actions enforce rules through shared UI/backend/MCP validation. Hidden and disabled inputs are omitted from execution; drafts remain in the active form.
- Embedded views update their filter inputs in place to retain unsaved cell drafts and save errors. Page filters never overwrite saved shared views.

## Formula tooling follow-up

- Native formula previews use a UTC minute clock; waking a suspended tab catches up without writing. Existing ordinary Markdown inline fields retain their behavior. This does not create automatic actions.
- Static diagnostics include all literal references in every branch. Dynamic property names are flagged rather than guessed. First-row database previews are examples, not whole-column type proofs.
- Inline buttons reuse declared actions; form-bound actions remain form submissions. Native JSON is the authoritative round-trip format; Markdown carries expression/action markers until the explicit M3 conversion work.
- PR #27 remains open for owner review; the earlier merge instruction was fulfilled by merging PR #26. Further milestones are stacked reviewable changes.

## Explicit Markdown promotion and export

- Promotion creates a new native page and preserves the source note. An immutable provenance snapshot supports download/recovery; it is not a synchronization link. Unknown HTML/diagrams stay inert/recoverable with notices.
- A stale source or existing target is rejected. Interrupted responses can be checked against the preview identity and source snapshot before opening a recovered copy; unrelated pages are never overwritten. Source revision checks describe the copied snapshot, not a cross-file transaction.
- Full native JSON is the lossless interactive format. Portable Markdown/HTML exports carry a manifest and attachment references; full vault export includes the attachment bytes. Inline actions never execute during export/import.
- Browser locks protect local filesystem promotion from cooperating browser sessions, while external desktop editors remain outside that lock. Browsers without file locks reject local filesystem promotion. Durable transactions/idempotent batch receipts remain M5.
- PR #28 passed GitHub checks and Android assembly and remains open for review. M3 continues on a separate stacked branch.

- Android file exports use the app's existing native export/share-sheet model rather than relying on WebView blob-download links. Generic hand-offs are bounded to 16 MB, use distinct app-cache files and grant read-only access to the selected recipient. Browser downloads retain their current behavior.

## Dependency identities (M2 follow-up)

- A dependency subscription identity is the sorted list of stable node IDs, plus `clock:utc-minute` when the expression calls `now()` or `today()`. It is not a hash of the result.
- Mounted pages recompute a consumer when its identity changes, a stored property/input/raw column value changes, or the text of a bound file changes. The minute clock is a separate reason and never writes.
- Inactive component versions are listed so an author can see them. Their source is not parsed into the active graph, so a retired expression cannot create a missing-reference warning.
- Column navigation focuses the document-table header. Databases using the Community grid virtualize columns and do not have that header; Open source still opens the database file. Focusing a column does not change stored data.
- Unrelated vault files do not rebuild a database grid. Relation targets still do, because rollups read them. This is in-memory identity tracking. The vault index records source revisions separately.

## Native diagram promotion

- A fenced `mermaid` or `excalidraw` block promotes to a native diagram. The original Markdown file is not changed. The fence text is the editable source and is also kept in the recovery copy.
- Mermaid is drawn with `securityLevel: 'strict'`. A diagram that does not parse shows the error and the source. It does not fall back to loose HTML.
- Excalidraw renders only for JSON whose `type` is `excalidraw` and whose `elements` is an array. The embedded preview is view-only, so opening a page does not rewrite the scene. Edit the source text to change it.
- Diagram source is limited to 100,000 characters. Larger fences stay recoverable source.
- Portable export writes the fence again. It does not claim that another app will show the live preview.

## Vault identities and index

- Each vault file has a public id, `mf_` plus 32 hex characters. It is not the database row key. Existing rows receive one at startup. That backfill does not change file text, bytes or revision.
- Legacy paths still open files. A reference may also be the public id, with `#column` for a database column id or current name. A missing target is reported and the stored file is left alone.
- Vault zip export adds `mindspace-identity.json`. Import keeps those ids when the path and SHA-256 match. A different hash or path is an identity conflict: the import stops before writing unless repair is `new-id`, which leaves the conflicting file untouched and reports the id.
- An ambiguous manifest, where one public id is used twice, fails before any write.
- The SQLite index is a projection under `MINDSPACE_INDEX_DIR` or the temporary directory. Source files in Postgres stay authoritative. Rebuild stages a new file and publishes it only after the write commits. Single-file refresh/remove update the published index in one transaction with expected-indexed-revision checks (identical retries are no-ops; a path-only change is a move) and never rewrite source files. Recover quarantines a corrupt file and rebuilds. On Render the index disk is ephemeral, so a missing index is rebuilt explicitly rather than treated as vault data.
- Queries allow at most 200 rows, 8 filters and selected columns from path, kind, public id and revision. Vault access is checked before an id is resolved, and an id from another vault is missing.
- Measured on this machine: 10,000 synthetic files built in 368 ms and a 50-row query returned in 17 ms; 100,000 files built in 1,989 ms and the same query returned in 24 ms. Those are baselines, not performance targets.

## Built-in component catalog (M7)

- The catalog is the 23 restricted tags, including `List`/`ListItem` for a simple list (`<List>` renders as `<ul>`, or `<ol>` with `ordered="true"`; `<ListItem>` as `<li>`) and `Table`/`TableRow`/`TableCell`/`TableHeaderCell` for a simple table (`<Table>` as `<table>`, `<TableRow>` as `<tr>`, `<TableCell>` as `<td>`, `<TableHeaderCell>` as `<th scope="col">`). Unknown tags, event handlers, and script blocks stay rejected.
- A capability bridge for custom JSX would need a separate logic worker, a checked message channel, no parent DOM, token, storage, or network, a kill switch, and stale-session rejection. The containment iframe does not provide that, so custom JSX stays closed.
- Button `action` is an id. Rendering the catalog or a button does not execute the action.

## Component containment probe (M7)

- The probe is a fixed document, not author JSX. The iframe sandbox allows scripts and does not share the parent origin.
- The page accepts a message only when `event.source` is that frame. A matching message from another source is ignored.
- Removing the frame is the stop control. The component SDK, custom JSX, and capability bridge stay closed.

## Typed component bridge protocol (M7 foundation)

- Bridge messages are accepted only from the expected frame source, mirroring the containment probe. Malformed messages are ignored by the accept helper; direct validation throws.
- A request binds a session and kind (`read`/`query`/`subscribe`/`action`) to an approved page or table reference (vault path or stable public id), with an optional stable row id. Unknown keys anywhere in the envelope, capability or payload are rejected.
- `action` requests require a stored action id and an idempotency key so a lost response can be retried safely; other kinds must not carry them. Queries are bounded text, never URLs. Asset references are vault paths only — never remote URLs or embedded bytes — and payloads must be bounded JSON-compatible data with forbidden keys (`token`, storage, network and DOM-shaped names) rejected.
- Read, action, query and subscribe execution are wired: `POST /api/components/bridge/read` executes `kind=read` only, re-validating the envelope and capability page/table references server-side (vault paths or stable public ids; page wins when both are present). Traversal/scheme refs, binary files and files over 1.5 MB are rejected, and row-scoped reads are rejected rather than returning a whole document. `POST /api/components/bridge/action` executes `kind=action` only: it requires a stored action id and idempotency key, binds the action to the capability page (a native `.mindpage.json`, or a bound database target declared by that page), forwards a bounded object payload as stored-action inputs through the existing transactional action service with server-read revisions so a lost-response retry replays by idempotency key, and rejects trash operations without page confirmation. `POST /api/components/bridge/query` executes `kind=query` only: bounded non-URL query text bound to a table capability (`.database.json` by vault path or stable public id), at most 1000 evaluated rows of the table's default view scanned and at most 100 matching rows returned (case-insensitive match over evaluated cells and stored values; an empty query returns the bounded first rows), and no writes. `POST /api/components/bridge/subscribe` executes `kind=subscribe` only: it re-validates the envelope and capability page/table references server-side (page wins when both are present), rejects extra fields, and returns the bound file's current revision plus a deterministic subscription identity (`sub:{session}:{path}:{rowId}`, with `*` when no row is bound) so a host detects changes by re-subscribing and comparing revisions; no push transport is added and delivery remains the host's job. Row subscriptions additionally require a table capability and an existing row id in that `.database.json`. Custom JSX stays closed; with all four kinds wired, the corresponding MASTER item is complete.

## Community grid selection (M8)

- The grid adapter is AG Grid Community. Pivot, grouping, server-side row models, range fill and Excel export are not enabled and are not described as available.
- Row marks live in the page. Copying them writes text to the clipboard and does not change the database file.
- Saved compound filters remain the view's AND/OR rules. A Community header filter is still a transient grid filter, not a saved view rule.

## Author calculations (M6)

- A calculation preview accepts declared input names and a JSON object of primitive values. Extra or missing names are rejected before the source runs.
- The clock is the supplied UTC timestamp. `Date.now()` returns that instant. `new Date()` is not a supported clock.
- `random()` and `Math.random()` use the supplied seed. The same source, inputs, clock, and seed produce the same fingerprint and result.
- The preview cache holds at most 32 fingerprints in process memory. It is not vault data. Saving a `.calculation.json` definition stores the source and does not execute it.
- Formulas remain the default calculation language. There is no parity corpus against every formula function.

## JavaScript prototype (M6)

- The prototype runs a fixed fixture list. It does not take author source, and it does not replace the formula engine.
- The server engine is a new Jint instance for every fixture: 100,000 statements, 8 MB, 400 ms and recursion depth 32. It has no CLR access. The engine is discarded, so a polluted prototype does not survive. A `TimeoutException` from that limit is contained and reported as a timeout. The same containment applies to calculation previews.
- The client proof is a worker whose only script is an infinite loop. The page terminates that worker after 200 ms. That worker is not given vault data, tokens or the document.
- Versioned JavaScript calculations, a parity corpus and an authoring panel stay closed. M6.2 needs a separate decision after this gate.

## Vault commands (M5)

- A command is an explicit list of create, update, append, trash and restore operations. Opening or rendering a page does not run one. Existing document buttons still execute through `run_document_action`, which writes one target and stores its receipt in that file.
- The idempotency key belongs to the actor and vault. The same key and operation list returns the stored receipt. A different list is rejected. Receipts older than 30 days are deleted, and only the newest 100 remain.
- Trash moves the file to `.trash/{publicId}/{original path}` and keeps the public id. Restore refuses an occupied original path. Undo is itself a command, so a later edit makes the whole undo fail before it writes.
- The Manage vaults panel can restore a trashed file and can record a key by creating `Commands/Check.md`. That button is an explicit command, not a preview.

## Mock connector (M10)

- The only connector is `mock`. It does not call a network, send mail, or post a message.
- The secret is encrypted with the ASP.NET data-protection purpose `mindspace-connector-v1`. List, invoke, logs, and MCP results do not include the plaintext.
- The credential belongs to the signed-in account, not to a vault file, so a vault export does not contain it. A read-only grant cannot save or delete it.
## Reminder pause and history (M9)

- Pausing a reminder clears its occurrences until it is resumed. The page text is not edited.
- A dismissal records one history row for that UTC instant. A repeat of the same instant does not add another row.
- History is personal. Another member of the vault does not see it. The server does not run a scheduler and does not send email or messages.

## Latest merge authorization

The owner now explicitly requested “Merge all prs and implement remaining work.” This overrides the earlier review-only pause: merge current project PRs in dependency order after successful checks, then continue the master-plan slices. PR #27 merged as 810456484ec2b6d8ecaf6fcc8ea5a7c8f37b0b94; PR #28 merged as 8a2eadf9c7b184764890578f5dbc121cc5aaf4b5. The native-export follow-up in #29 must pass its updated Android CI before merging.

## 26 November 2026 — roadmap reconciliation and sync reliability

- Merged PRs #30–39 supersede earlier local milestone work. Open #40–42 are in progress, not delivered main features. The master plan remains the single progress ledger.
- Snapshot/delta `revision` is an opaque change-log cursor, distinct from a vault's internal content revision and each file's optimistic revision. Clients must round-trip the cursor, never calculate one. Existing JSON field names remain compatible.
- A same-account, same-stable-vault-ID synchronization reset is not a workspace switch. Permission downgrades still disable writes; another ID, even with the same display name, invalidates an old preview.
- “Create interactive copy” explains the previous “Promote page” action. The original Markdown is retained and the destination remains create-only.

- The next M8 delivery uses existing M5 server command receipts for safe bulk edits. Local-folder receipt storage, relation/file/rich cell bulk assignment, grouping, pivoting and Excel are separate slices. The supported property list is deliberately explicit and shared by UI/MCP.
- Bulk preview is read-only but includes a fresh UTC timestamp in the proposed file; it is not marked idempotent. Callers must retain the exact preview operations and key for write retries. A no-op generates no command.

- Authentication context is an explicit session generation, not the account-mode boolean or the rotating access token. Account/token setup and sign-out advance it; same-account refresh does not. Pending previews/results are rejected after a session change.
- Bulk selection includes only records visible after the saved view and Community's transient filters. Hidden selected records are excluded until shown again.

- Command preflight alone is not sufficient for concurrent writers. The existing file Revision column is also an EF concurrency token; failed raced writes roll back the whole command. Single-file saves return the latest revision/text for conflict recovery. No new database column or file format is introduced.

## Shell parity (M11)

- The parity matrix documents the current Angular shell. React replacement, durable offline drafts and a physical Android install remain separate gates.

## Additive component platform — 26 November 2026

- The owner's latest direction is a low-code React component platform alongside Markdown, canvas and databases, not a mandatory Angular-to-React shell migration. The existing formats and local native-page templates remain supported.
- CP1 uses the existing declarative JSX subset and trusted React built-ins; full custom React JavaScript/hooks/imports require the later terminable-runtime/capability bridge. Naming and UI explain that distinction.
- Reusable definitions have stable identities; separate instance files intentionally share their settings when embedded more than once. New instances give independent values/bindings.
- Publication is explicit and retains five previous source/schema versions. Missing pins show a hint, never silently upgrade. Generic file tools remain available for malformed source recovery.
- Rollback is explicit and never rewrites history: `rollbackLibraryComponent` republishes a retained previous snapshot's source and property schema as a new version (the current name, fallback and disabled state stay), so the pre-rollback version is prepended to `previous` and the rollback is itself reversible within the five-snapshot cap. Rolling back to the current version or to a version outside the retained window throws instead of silently following latest. MCP/UI wiring for rollback is a separate slice.
- Mounted component subtrees render inside `ComponentErrorBoundary`: a render-phase throw in one component shows its fallback (`Component unavailable` by default, or the `fallback` passed to `ComponentRenderer`) in an alert region instead of unmounting the host document, and a new source remounts the boundary so fixing the source recovers the mount. Errors thrown while the element tree is constructed keep the existing host handling (definition fallback plus the message), and no error detail or stack is rendered.
- Instance pins are explicit: `pinComponentInstance` pins to the current or a retained version only when that release still validates and declares the instance's props/bindings, `unpinComponentInstance` makes the instance follow the latest publication again, and `repairComponentInstance` re-pins an instance whose pinned version was evicted from the five-snapshot window (or whose schema no longer matches) to `lastWorkingVersion` — the newest valid, schema-compatible release — throwing when no compatible version exists. Pin/unpin/repair never mutate the original instance and never change disabled state; MCP/UI wiring is a separate slice.
- A component manifest is derived, source-free metadata: `componentManifest` validates the definition first, then records id, name, runtime, version, disabled, fallback, prop schemas, retained versions, last-working version and source length without embedding source. `parseComponentManifest` re-validates shape, typed defaults and version ordering at import boundaries, and `componentManifests` lists a registry with paths while keeping malformed files as errors. No MCP/UI wiring in this slice.
- Accessible presentation is definition metadata, not per-instance settings: validated `presentation` (sizing, bounded min-height, focusable, accessible label) resolves with defaults (auto/0/false/definition name), rides in manifests (legacy manifests without it parse with defaults), survives publish unless replaced, and is applied by `ComponentRenderer` plus the library host to the mount surface (width cap, min-height, named region, tab focus). Reusable templates export a pinned definition version with copied typed defaults; instantiation copies them again, so template, definition and instances never share mutable prop bags, and overrides must be declared and correctly typed.
- Dashboard/app composition carries the same metadata: resolving a `library:<id>` node returns the definition's resolved presentation as `componentPresentation` (separate from a node's JSX `presentation` string) and the renderer applies it to the mount surface, so sizing/focus behaves the same in dashboards as in pages. Rich-cell end-to-end verification is covered by a production browser test: a document-type cell's record page renders in the record-peek dialog through the same connected-document and component hosts as pages, so the resolved presentation applies there too, and the registry item is complete on that evidence. Legacy inline document components are a separate definition type without registry presentation and are unchanged.
- Page/Markdown/canvas hosts use the same component implementation. Context bindings initially target native pages; direct Markdown-frontmatter/database-query hooks and nested custom tags are follow-ups.
- UI and MCP share schemas/publishing. Embedded actions use the existing single-file native action service with revision checks and receipt replay; destructive confirmation stays on the source page. Multi-file capability SDK actions are later command-service work.
- Failed drafts are retained in memory per account/vault session and can be downloaded. Durable browser/process restart recovery remains separate work. No production vault content is rewritten or seeded by this implementation.

## Fitness app F1 — 26 November 2026

- “Implement” starts the approved delivery order with Today and Diary. Workout logging, measurements/charts and external food search remain F2/F3/F5; no sample health records or calorie goals are created.
- The root `Mindspace.app.json` selects a registered first-party React recipe and native database paths. Markdown/canvas remain builder surfaces; this does not enable arbitrary React hooks/imports or a shell migration.
- Food nutrition is manually supplied per serving; quantities scale it. Diary dates are local dates, historical nutrition is stored in each entry and dated user goals do not change earlier days.
- F1 saves use existing atomic command receipts and optimistic file revisions. Pending-request reload recovery is session-scoped; unsubmitted forms and offline/process-restart drafts are not durable yet. No automatic reconnect writes.
- The old gym content is already archived in Personal, with a verified ZIP backup. This code change does not seed or replace production vault files before deployment.

## Generic app composition AP1 — 26 November 2026

- The owner asked to save the personal-app-platform plan and start implementation. The authoritative ordered plan is `docs/plans/APPLICATION-PLATFORM.md`; AP1 is a composition/inspector foundation, not a claim that AP2–AP5 are complete.
- Version-2 root compositions coexist with the live version-1 Gym recipe. Installation is create-only and never silently converts or replaces Gym/data.
- Reuse existing component definitions, declarative JSX parser and native command receipts. App-local variants are stored inside the app; promotion into separate reusable definitions is later work.
- Runtime actions initially navigate or assign typed transient state. Native record forms/mutations, formulas/relations, drag/drop layout and arbitrary React hooks/imports are subsequent gates.
- One root app per vault initially. Inspector drafts are in-memory; attempted command recovery uses the existing session-scoped storage. No production app is installed during source implementation.


## AP2 reusable record applications (2026-11-27)

- After merging AP1 PR #46, implement the first AP2 slice rather than combine every later platform feature into one release. Expense tracking is the second domain proving shared composition contracts; Gym data and app configuration are preserved.
- One root app per vault remains the current entrypoint. Expense installation is explicit, empty and create-only. No imported/fabricated financial history or currency conversion.
- Reuse native schema, formula evaluator and command receipts. Forms initially edit title/text/number/date/checkbox/select/status; specialized relation/file/rich editing and paginated data slots are follow-ups.
- Data actions operate through trusted schema-driven form/row controls. Custom declarative JSX presentation does not execute arbitrary write handlers.
- Durable form inputs are scoped to the account/vault and retain captured revisions. Stable record IDs prevent repeated creates when command-session recovery is lost; full offline synchronization and durable cross-device receipts remain future work.


## AP2 pagination (2026-11-27)

- PR #47 is merged. This slice adds query pagination and MCP parity before relation/file/rich editors and configurable row layouts.
- Pagination uses a declared zero-based numeric `pageState` with a fixed bounded query `limit` (1–100). Existing queries without `pageState` retain their first bounded slice. No existing app document or production vault is rewritten.
- Count and sum always describe the full filtered result. Paging slices after sorting; ordinal text comparisons and stable record IDs resolve sort ties consistently across browser and backend runtimes. Filter changes reset affected page state; shrinking results clamp to a valid page. Pagination is live, with no snapshot lock across requests.
- Selection is independent of the displayed page but still constrained by the query's filters. A selected record remains in the picker and detail view while paging, and becomes unavailable when removed or excluded by filters.
- Reuse the bounded native query engine and source-size/record limits. This is client/shared-engine paging over already-loaded native files, not an indexed server query service. Indexed large-history work remains AP5.
- MCP `query_app_records` is read-only, takes transient declared state overrides and returns app/data revisions plus effective pagination metadata. Record projection does not confer write permission or bypass query scope.


## AP2 relation fields (2026-11-28)

- PR #48 is merged. Implement native relation fields now; file/rich editors, configurable layouts and multi-step actions remain follow-ups.
- A relation form field declares a `query` targeting exactly its native relation property's `database`. It stores a unique ID array, supports `maxItems` (1–100, default 100), and requires a nonempty array when required. `maxItems:1` is a single-record selector, still using native array storage.
- Picker search is a case-insensitive substring of the native title, capped at 200 characters; options use the target query's filters/sort and bounded page size. Picker paging/search is local and does not change app state or discard selected IDs on other pages.
- Labels only read database paths explicitly declared by app queries. Display may name an existing related row outside an action's selection filter; query filters constrain selection, not vault authorization. Missing targets retain their IDs and show an unavailable label until explicitly repaired or removed.
- Selected IDs are rechecked against current target data and scope during preparation. Commit still guards the source database revision only; there is no atomic cross-file foreign-key lock, cascade or target mutation. A target changed after preparation can become unavailable later, matching native loose relation semantics.
- Scoped durable drafts support relation arrays; malformed drafts remain recoverable through download/cancel. Existing production vaults and templates are not rewritten or seeded.


## AP2 native file fields (2026-11-28)

- PR #49 is merged. Add native file selection/upload/download now; rich text fields, configurable layouts and multi-step actions remain separate follow-ups.
- Files fields declare a canonical vault folder, optional lowercase extension suffixes/maxBytes, and maxItems (1–100). Values remain unique native path arrays. Existing files are rechecked against current metadata during preparation; there is no atomic cross-file lock or cascading delete.
- Explicit uploads write immediately to a content-hash plus sanitized-name path under the configured folder. Identical bytes/name reuse that file; different bytes at an existing derived path cause conflict rather than overwrite. Record save/retry/undo operates independently and never silently deletes uploads.
- Reuse native 4 MB binary and 1.5 MB UTF-8 text limits; a field may lower its byte limit. Metadata-only file browsing supports up to 10,000 vault files with 25 options/page and bounded search.
- Drafts store file paths, not upload bytes. An interrupted upload may be retried while its File object remains in memory, or reselected after reload to reuse the derived path. Cancelled/unattached uploads remain available in the vault for explicit cleanup.
- Downloads use authenticated vault reads and the existing web/native export flow, preserving account/vault context. Read-only users can download saved links, but upload requires writer scope even for an identical existing file.
- No production vault, existing app or template is rewritten or seeded. File contents are not passed to declarative JSX.

## AP2 rich fields (2026-11-28)

- PR #50 is merged. Rich fields opt in through a native text property's `contentFormat: "markdown"`; legacy text remains plain and no data migration runs.
- Stored values remain exact Markdown strings. Opening, previewing and switching modes does not write; an actual visual edit may normalize basic Markdown. Advanced HTML/wiki/image/math/table/reference/indented syntax stays in Source. Preview is an inert subset: HTML is literal text, images are alt text, checkboxes are display glyphs, diagrams/formulas/components do not execute.
- Rich app forms reuse the existing draft, required/10,000-character, revision, retry, permissions and undo contracts. Native database grid cells continue using the existing string editor; rich visual editing is provided in composable app forms.
- Native property settings expose Plain text/Markdown. MCP can write that metadata with existing native database tools, query it with `query_app_records`, and pass Markdown to `prepare_app_record_action`. No extra write endpoint or tool is needed.
- Saved app list/table/detail values render safe rich previews. External links use explicit user gestures and opener isolation; available vault-relative links use the trusted host navigation guard. Editor preview never leaves the dirty form. Heading-only links are not enabled in this first rich-property slice.
- No production vaults, root app templates or existing note/canvas formats are rewritten. Next AP2 items are configurable row/field layouts and multi-step actions; AP3–AP5 remain planned.

## AP2 native record layouts (2026-11-29)

- PR #51 is merged. Add declarative native field slots on `AppNode.recordLayout` / `AppVariant.recordLayout`, outside scalar `props`. The nearest instance/variant layout replaces the whole inherited layout; clearing a local override restores inheritance.
- A layout has 1–3 desktop columns, 1–10 sections, and at most 30 distinct native property slots. Sections have stable IDs and optional title/description; slots have property ID, optional label/help and a span of 1..columns. At widths below 768px, field columns/spans collapse to one. Tables keep horizontal scrolling and use sections as grouped column headers.
- Forms must mount every save-action field exactly once, including optional fields. Layouts cannot add computed/unlisted inputs, hide action inputs, change validation/defaults, or introduce new writes. Views can choose a native-property subset/order, including calculated values. Native database schemas and values are unchanged; display aliases do not rename property IDs.
- Support native forms, lists, tables and details, including existing rich/relation/file controls. A table uses either its existing `fields` list or `recordLayout`. Native layouts and a replacing JSX presentation are mutually exclusive to avoid silently ignoring configured slots.
- Expose layout limits in `get_app_component_catalog`; read/prepare/publish through existing app composition tools and the shared parser. No new tool or alternate write path is required. Layout changes retain explicit publication, revisions, reader/account boundaries, receipt replay and undo.
- Builder editing uses a scoped JSON layout control and existing Apply/Publish/Reset actions. Visual drag/drop and arbitrary repeated component trees remain AP3 work; these slots deliberately mount trusted native field/value components. Existing unconfigured nodes retain their current rendering and production vaults/templates are not rewritten.

## AP2 multi-step actions (2026-11-29)

- PR #52 is merged. Add bounded named UI sequences plus companion record steps on existing save actions. Existing actions/forms remain compatible. The old single-record preparation endpoint rejects actions with companion steps so it cannot silently save only the first record.
- A UI sequence references 1–12 expanded navigation/state leaves, with at most one final navigation; nesting depth is four including leaves. Cycles, missing references, writes in UI sequences and unsupported follow-up metadata are rejected. UI state is transient and typed; effects apply only after confirmed data commit and are not undone with data.
- Save actions may declare 1–8 companion steps, each targeting a leaf save action. Every target action field is mapped through one explicit binding: submitted/normalized primary input, app state, primary record ID/single-ID relation, or a bounded literal. No arbitrary expressions, scripts, loops, external effects or cascading deletes run.
- Companion IDs use an unambiguous length-prefixed action/primary-ID namespace plus stable step ID, with a combined 100-character limit. Default steps upsert that identity on primary create/update; `when: "create"` skips them on edits. Adding a workflow does not backfill history; default companions appear/update when a primary record is saved. Deleting a parent does not cascade.
- Stage all changes in memory, validate through the existing native actions, coalesce repeated database paths, then submit all returned operations as one existing transaction/receipt. Changed database revisions guard commit; replay uses the exact original payload/key and undo restores the entire data command. The aggregate UTF-8 payload limit is the command service's 1.5 MB. App sources remain bounded at 4 MB and sequence file metadata at 10,000 vault files.
- Primary revision comes from the open form; secondary data is read fresh during preparation and its revision guards the returned write. App/library/untouched relation/file dependencies are checked during preparation, without an atomic read-dependency lock. Atomicity covers the changed database files. Uploads remain separate and are not removed by undo.
- Post-save UI effects run once per form completion, including receipt recovery; cancel and failed preparation/commit do not run them. If app source changed, skip follow-up UI effects rather than using a newer definition. The runtime exposes the additional record count before saving. Durable cross-device workflows and a visual action graph editor remain future work.
- `prepare_app_record_sequence` and `/api/apps/actions/prepare` share the engine. UI-only plans accept action/state and return no operations; native plans require current app/primary revisions. Existing command tools retain writer/account boundaries. Production vaults and templates are not rewritten.

## AP3 native reusable component authoring (2026-11-29)

- PR #53 is merged. Deliver the first AP3 slice before visual insertion/arrangement. A `.app-component.json` is a native app preset referenced by `preset:id`; the existing `.component.json` / `library:id` declarative JSX library remains supported. Markdown, canvas and existing apps stay compatible.
- Definitions use a stable ID, display name, enabled flag, current numbered native specification and five retained releases. The base must be one catalog `ui.*` component; nested preset/library bases and new arbitrary prop schemas are outside this slice. Native controls, actions, field layouts and slots keep their validation and rendering. Optional JSX uses the existing bounded declarative template language, not executable JavaScript/hooks/imports.
- Promotion flattens the selected published instance's static inherited defaults/layout/JSX. Its ID, live bindings and child slots remain on the instance. It never snapshots live counts, filters, records or state. A layout relying solely on dynamic action/query bindings must first have a compatible static context; promotion does not invent dependencies.
- Promotion creates a new definition and rewires that single instance in one revision-checked command. Updates preserve the ID, require the current definition version/revision and publish version+1. The server checks current app instances/variants against the new specification. Pin compatible retained releases before incompatible updates; a used pin cannot be pruned. Definitions may move while keeping their ID; duplicate identities are unavailable.
- Used-definition publication includes an unchanged root-app update as a transaction revision guard. This advances the app revision and stales open form saves even when root text is identical. Atomicity covers the returned changed files; database/library/other read dependencies are checked during preparation rather than held under a universal read lock. Return and submit every operation together using the existing receipt, exact retry and undo flow.
- While a native form is dirty, shared component sources remain frozen on screen if any definition changes. Inputs/actions remain mounted, saving is blocked and the draft can be downloaded/cancelled before loading the new controls. This intentionally uses a conservative vault-wide definition-change check rather than risk losing form inputs.
- Definition source edits are session drafts with an unload guard, conflict retention and download/discard controls; durable cross-reload definition draft recovery is later work. Published instance edits use the existing Apply then Publish flow; local props/bindings/children remain explicit when choosing another preset.
- List/prepare/promote MCP tools share the HTTP/pure-engine implementation. Preparation is read-only; writes still require the command service's writer/account boundary. Source limits: 100 definitions, 4 MB combined app context, 750k characters per definition, version 1..1,000,000, five previous releases and 1.5 MB UTF-8 per publication command. No production vault/data is rewritten.

## AP3 visual native structure authoring (2026-11-29)

- PR #54 is merged after its checks and Android APK workflow passed. Deliver native component/slot insertion and arrangement before arbitrary repeated row trees or style-token authoring. No production vault, database, Markdown or canvas content is rewritten.
- The visual outline selects existing instances in the current screen. Insertion uses catalog components plus compatible app variants/native presets, with typed static-property controls and selectors for existing queries, actions, text state and form targets. Existing library components remain usable in source; this panel does not create new library definitions, queries, actions, schemas or state implicitly.
- Destination slots come from the resolved native catalog, including inherited preset/variant containers. Stable IDs are unique across the app, including screens. Positions are zero-based in the destination after detaching a moved subtree; blank/omitted positions append. Reordering and moving preserve the entire subtree, bindings and local overrides. Screen roots cannot move/remove; invalid slots, duplicate IDs, cycles, depth/node limits and broken references reject the whole edit.
- Removal requires explicit UI confirmation and affects the selected component plus descendants, never records or definitions. Referenced forms cannot be removed until their callers are rewired. Roots may change layout. Native grids support 1–4 desktop columns and 1–2 phone columns below 768px, defaulting to the existing one-column phone layout; stacks retain 0–64 spacing. Fixed layout editing rejects an existing binding on that property instead of silently replacing it. Resetting local properties through the existing inspector restores inheritance.
- Structure/layout operations update the local app preview and source, then publish explicitly using existing revision checks, exact receipt recovery and undo. Unapplied inspector edits, definition drafts, dirty record forms, read-only access and pending saves lock structural changes. Insertion fields are command parameters; only inserted/applied changes are included in the existing guarded app draft, without durable cross-reload designer draft storage.
- Move/reorder buttons and the outline provide keyboard and touch alternatives without requiring drag gestures. Native record layouts/field sections retain their existing JSON editor; arbitrary repeated-row children, full drag/drop, breakpoint-specific field layouts, style tokens, multi-launcher embedding and full executable JSX remain later work.
- `prepare_app_structure` and `/api/apps/structure/prepare` share the pure edit module used by the visual builder and return one root-app operation without writing. The MCP catalog becomes 120. Preparation may be read-only; committing retains existing writer/account boundaries. Source/dependency validation happens during preparation; there is no new universal read-dependency lock.

## AP3 reusable row component trees (2026-11-30)

- This work is PR #56, not merged PR #55 (`6bd6634`, visual structure). Extend `ui.records` with an optional native `row` slot; retain default list/table/recordLayout behavior when no nonempty row template exists. Production vault data is not rewritten. Product head `e073304` passed 787 frontend, 187 backend and 234 browser checks. The debug APK assembled; Actions artifact upload is best-effort because the account artifact quota is full and this token cannot delete the 138 retained APK artifacts. A missing or tiny APK still fails the job. New artifacts are retained for 5 days. The owner can delete old `mindspace-apk` artifacts to restore uploads; usage may take 6–12 hours to recalculate. Main-branch GitHub Releases remain the sideload attachment.
- Row slots contain read-only native presentation trees: stacks, grids, cards, headings, text, metrics, dividers, native field values and explicit global UI buttons. Compatible native presets/variants and declarative JSX presentation remain reusable. Nested lists, forms, pickers, inputs, detail views, pagination and library:id components inside rows are outside this first slice. Native edit/delete controls stay outside the template and retain their configured query/form/action, dirty-form, permission, revision, receipt and undo guards.
- `ui.record-value` has `property`, optional `label` and `showLabel` properties. It validates the property against the host query and reuses native Markdown/file/relation/calculation rendering. Arrays remain native values; missing/null cells show a placeholder. Contextual native field presets expose `rowFields` dependency metadata and validate against each actual host query.
- A node binding may use `{row:propertyId}` only inside a row slot and only for catalog `rowBindings` presentation keys. Scalar text is converted to text; other primitive values retain their type; null/missing cells use the target property's default. Non-scalar values require native field components. Row data cannot select queries, actions, paths, layout or form targets. Explicit UI buttons/JSX actions may change global transient app state/navigation, with existing dirty-form guards; they cannot directly run record writes.
- A template has at most 40 component nodes, its query page limit is at most 50, and all app templates share a conservative 2000 expanded-native-component budget based on configured page limits. Runtime resolution and publication enforce limits; templates are validated even with empty queries. Existing overall 300-node/depth-16 app limits remain. Only the current native query page renders; counts and sums still cover all matches.
- Template source IDs are logical identities shared across rendered rows. React keys/native actions use stable record IDs; row cells receive a fresh scoped value context without altering definitions, instances, schemas or database values. An empty query shows placeholders only in the designer, never phantom records at runtime. Moving a row-bound node outside its scope or publishing incompatible fields fails validation.
- The visual designer provides Create row template, native slot insertion/arrangement, native field selection and explicit row-binding controls. Insertion/binding changes are local until ordinary app publication; unapplied inspector edits, read-only access, pending saves, definition drafts and dirty forms remain guarded. Promotion retains row bindings on the instance and never snapshots a first row.
- Extend existing `prepare_app_structure` with `kind:bind-row`; empty/omitted field clears an existing row binding, without silently clearing another binding kind. Existing catalog/read/prepare/promotion/command tools expose the feature through the shared parser; no new MCP tool is required (catalog remains 120). HTTP/MCP account/writer boundaries are unchanged. Branch APK/backend versions must match before using the new row contract.

## AP3 style tokens (2026-11-30)

- `Mindspace.styles.json` is optional. A missing file does not rewrite notes, apps or the live Gym vault. Accent-only app themes stay on the existing light appearance.
- Tokens are hex colors with separate light and dark palettes. Text contrast is 4.5:1 and focus contrast is 3:1, checked before a style document or an opted-in app theme is accepted. Arbitrary CSS, names, and functions are rejected.
- Page overrides live in that one style file, not in note frontmatter, so saving a page style does not rewrite the note. At most 40 Markdown or `.mindpage.json` paths.
- An app opts in by setting `theme.colorScheme`, `theme.useVault`, or a light/dark palette. Component text and background are set together. Those colors cannot select actions, queries, or write targets.
- Settings and the page panel edit tokens with ordinary fields. JSON replaces the whole document only when the advanced field is filled. The app builder applies a published theme locally, then uses the existing Publish app command. Vault styles use one create or update command, with the same retry and undo.
- MCP adds `inspect_style_contract`, `read_vault_styles`, and `prepare_vault_styles` (catalog 123). Preparation does not write. Readers can prepare and cannot submit. A missing file reads as the built-in document with `stored: false`.
- If a stored vault palette cannot be combined with an app theme, the app shows the contrast error and keeps the previous readable appearance. It does not write a repair.
- Publish previews are a separate slice. Multiple apps per vault, AP4 real apps, and AP5 hardening remain later.

## AP3 publication previews (2026-11-30)

- Opening a publication preview does not write, run record actions, or share anything. Desktop and 360×800 frames use the current published source.
- A share snapshot exists only after an explicit action. It is one create of `Previews/{id}.preview.json` containing the preview's own sources and no account credential. Undo or deleting that file revokes it.
- `preview_publication` is read-only. `prepare_preview_snapshot` refuses to prepare unless `share` is true. Readers can prepare and cannot submit. A contrast error is reported and is not repaired by a write.
- Multiple apps per vault are a later slice. AP4 and AP5 remain later.

## Multiple apps (2026-11-30)

- A missing `Mindspace.apps.json` still means the vault has one app at `Mindspace.app.json`. Adding an app creates a new `.app.json` and a registry entry. It does not rewrite the original app, its records, or its styles.
- Switching changes only the registry's active id. An app with `access: "write"` is refused to someone who cannot edit the vault. `ui.app-embed` shows another app's title and screen names, rejects a self-embed, and has no write controls.
- Desktop and phone use the same switcher in the app header. AP4 real application builds and AP5 hardening are not started.

## AP4 Gym food and targets (2026-11-30)

- Gym is a version-2 app at `Apps/Gym.app.json`. It does not replace `Mindspace.app.json` or the v1 `nutrition-diary` recipe. A vault that already has a root app keeps that app active.
- `Fitness/Food diary.database.json` and `Fitness/Nutrition goals.database.json` are created only when absent. An existing file is kept when its property ids, types, and meal options match. Rows, extra properties, and the v1 recipe are not rewritten. A mismatched schema rejects the install.
- Serving totals use a generic `sumScale` on a numeric property. The effective goal uses a generic `lte` filter, a descending date sort, and `window: 1`. An empty date matches nothing. No calorie target, history, or measurement is invented.
- The food form's date has to match the diary-date filter or the save is refused. That is the existing action-query rule, not a second food store.
- App read, query, record, structure, file, and definition tools take an optional app path. Omitted, they use the active app, then `Mindspace.app.json` when there is no app list. A vault move rewrites query paths in every `.app.json`.
- Workout logging, rest timers, measurements, charts, and the study workspace are later AP4 slices. AP5 hardening is not started. Custom JSX stays on the existing declarative renderer.

## Explore World app (2026-11-30)

- The live Explore World vault is not stored in this repository. The app is an installable composition, the same pattern as Gym, so it can be added to that vault without a production write from this change.
- New files are `Apps/Explore.app.json`, `Apps/Explore/Places.database.json`, `Apps/Explore/Trips.database.json`, and `Components/Explore/Place title.app-component.json`. Notes such as `Places/Leh.md` are named in the app text and are never install targets.
- An existing database at one of those new paths is kept only when its property ids and types match. Rows are not rewritten. A mismatched file rejects the install.
- The map uses OpenStreetMap tiles already used by connected documents. The Google Maps control is a normal search link built from latitude and longitude. No maps API key is added.
- The app theme sets `useVault` and `colorScheme: inherit`, so light and dark follow `Mindspace.styles.json` when that file exists and the built-in palettes otherwise. The install does not create or replace the style file.
- If the vault already has an app, it stays active. Switch to Explore World in the app header. Publication preview does not write. Remaining AP4 slices and AP5 are not started by this app.

## shadcn/ui rollout — 2026-12-02

- Use source-owned open-source shadcn/ui patterns, Radix accessibility primitives and scoped Tailwind without preflight. Do not include paid Shadcnblocks assets.
- Keep the Angular shell and lazy React mounts; TSX is enabled for repository components. Existing vault JSX remains declarative until the separate capability-isolated runtime is implemented.
- Deliver this large rollout as sequential reviewable PRs. The foundation changes existing visual primitives and app controls, not owner data or file formats. Full runtime, expanded MCP/builder contracts and the remaining surface redesigns are tracked in docs/plans/SHADCN-REACT-PLATFORM.md.
- Density is a device/browser preference; compact mode does not shrink mobile control heights. Vault/app theme overrides retain precedence.
- Gallery examples are explicitly illustrative and cannot access vault services. Do not present the gallery as a completed live app redesign or an enabled custom React runtime.

## Registered JSX catalogue — 2026-12-02

- Expand trusted declarative JSX additively with structured card parts, alerts/skeletons and enum-validated button variants/sizes. Keep arbitrary JS/imports/events closed until the separate sandbox runtime.
- The catalogue and visual-edit helper are shared with the MCP data engine. A read-only preparation tool does not read a vault, write, publish or execute actions; normal revision-checked publication is still required.
- Visual editing changes one opening tag and preserves surrounding source. A value containing both literal quote styles must be edited as child text; failed visual edits preserve the source. Inserted examples use explicit placeholders until the owner chooses their bindings/assets/actions.

## Fitness Pal plan (2026-12-06)

These are the recommended defaults for [docs/plans/FITNESS-PAL.md](docs/plans/FITNESS-PAL.md). This note does not build the app.

- The product is a dedicated React diary, not a composed Gym or Explore screen. F2–F5 and the Gym composition (#61) are superseded as the fitness product. Their code stays until the owner confirms a later hide. The Explore app (#62) stays in the repo and is not installed into the new vault. Both server vaults were deleted on 6 Dec 2026, so there is no live diary to migrate.
- The new vault is named **Fitness**. It is created empty after `DATABASE_URL` points at a free Neon Postgres. The free Render database `mindspace-db` expires 13 Dec 2026. The connection string is typed into the Render dashboard and is not written into the repo.
- ChatGPT calls `log_food` once. The server writes when every item resolves to one food. If an item matches several foods, the tool returns candidates and writes nothing for that item. It does not pick a brand or a meal the user did not name. An unnamed meal is stored as snacks with `mealUnspecified`. "Today" is the device's local diary date, not a UTC instant.
- A catalog miss is saved only when the caller sets `estimate: true` and sends the nutrient numbers. The diary shows it as needing a check. Exercise does not add calories back into the food budget.
- Food sources stay free. USDA FoodData Central is public domain and needs a free API key in the environment, not in git. Open Food Facts is used for barcodes under its licence, with attribution. The full IFCT 2017 tables are not vendored until redistribution is confirmed. FP1 seeds a small staple list (roti, paneer, peanut butter, and a few others) as Mindspace foods. `roti` is a serving on the roti food, not a global unit. Global units are g, ml, piece, and cup.
- No calorie goal is invented. Remaining calories appear only after the owner sets a goal. Water defaults to a 2000 ml target and a 250 ml quick add, shown as a personal setting rather than advice.
- Tailwind and shadcn/ui render inside `#fitness-pal` with preflight off, so the Angular shell keeps its current CSS. Dark mode follows the existing theme preference. The phone layout is designed at 360×800, with a bottom tab bar and safe areas.
- Each milestone is one reversible PR. Hiding the old "Create fitness diary" and "Create gym app" buttons is a later change, not a deletion of the commands.

## Fitness Pal UI mockups (2026-12-07)

- The four images in [docs/plans/fitness-pal-mockups/](docs/plans/fitness-pal-mockups/) (Dashboard, Diary, Add Food, Progress) are the visual reference for FP2–FP4. They are AI-generated concept mockups with synthetic sample data. The build follows their layout, style, and Android feel; it is not pixel-exact.

## Fitness Pal implementation (2026-12-09)

- **One-time PR exception:** FP1–FP5 are delivered together in PR #67 (rather than five separate PRs) to conserve coding usage. This is a one-time exception to the one-PR-per-stage rule; future stage 6 (optional shadcn shell restyle) remains a separate PR.
- **Food matching & estimates:** `log_food` and `search_foods` match whole words only and auto-pick only on a unique exact name or exact alias match. Any other word match (such as `milk`, `cheese`, or `tea`) returns candidates without writing. When `estimate: true` is sent with all four nutrient fields (`calories`, `protein`, `carbs`, `fat`), the estimate is logged directly with `source: "estimate"`; updating an estimate's `quantity` rescales its nutrients proportionally.
- **Tool contract & first-use setup:** `date` is required in the user's local date (`Asia/Kolkata`, `YYYY-MM-DD`) and tool descriptions target `vault: Fitness`. `log_food` initializes any missing `Fitness/*.database.json` starter files atomically on first successful write.
- **Offline queue & barcodes:** Offline `log_food` items freeze their exact `CommandOperation[]` payload and `idempotencyKey`, resend the exact saved request on reconnect, treat `"already exists"` responses as saved, surface non-network errors, and continue flushing remaining queued items without blocking. Open Food Facts barcode lookups (`/api/fitness/barcode/{code}`) convert kJ to kcal when kcal is missing, flag missing nutrients as `incomplete`, send a contact `User-Agent`, and use in-memory caching plus a 20 req/min rate limit (`fitness-external`).

- **Fitness Pal review follow-up (2026-12-10):**
  - USDA FoodData Central search (`/api/fitness/usda/search`) sends `USDA_FDC_API_KEY` via the `X-Api-Key` request header rather than a URL query parameter.
  - Fitness Pal shares `mindspace-theme` (`light` / `dark` / `system`) in `localStorage` and updates `document.documentElement.dataset.theme` rather than maintaining a separate `mindspace-fitness-pal-theme` key.
  - Non-error status notices (including `"Saved to your vault."` + `Undo`) render in a floating bottom `.fp-snackbar` above the tab bar so the `360x800` Dashboard keeps the Steps & Exercise card clear of the bottom navigation bar.
  - Camera-based live barcode capture remains manual EAN/UPC entry in the Barcode lookup sheet without adding a paid or heavy camera plugin.

## MCP Apps cards (2026-12-10)

- Every MCP tool returns `structuredContent` for a card and one line of text for hosts that cannot draw a card. Fitness Pal tools use a dedicated card (log, ambiguous chooser, search, day, goals, weight, water, exercise, undo, and the other fitness writes). Every other tool uses one shared result card.
- ChatGPT reads `openai/outputTemplate` and `text/html+skybridge`. Claude and Gemini Enterprise read `_meta.ui.resourceUri` and `text/html;profile=mcp-app`. The same HTML is registered at both URIs. Personal Gemini does not draw widgets yet, so it shows the text line.
- Cards are self-contained HTML. They do not load a CDN or a paid chart library. Light and dark follow the host theme, then the device theme. The open link uses `Mcp:OAuth:PublicUrl` when that is set, otherwise `https://mindspace-vault.onrender.com`.
- An ambiguous `log_food` result keeps the quantity, unit, and meal so a choice button can call `log_food` again with the chosen `food_id`. Undo calls `undo_last_fitness_write` through `window.openai.callTool` or the MCP Apps `tools/call` bridge. `log_exercise` records the activity and does not add those calories back to food remaining.

## Notion-style shell (2026-12-10)

These decisions close the open questions in [docs/plans/NOTION-UI.md](docs/plans/NOTION-UI.md). The plan PR does not change the shell.

- **Inbox** holds three kinds of item: personal reminders (the existing reminder inbox), mentions, and app notifications. A mention is a wikilink or block reference that points at a page in this vault and appeared after the inbox was last opened; the shell computes it from vault text on the client. App notifications are local shell events (install finished, save failed, reminder became due). There is no stored log of MCP assistant writes that is safe to show, so the inbox does not invent "ChatGPT logged lunch". A later change can add that line only when the client can name the actor without reading a token.
- **The sidebar groups pages by top-level folder** (Fitness, Trips, and so on). Notes at the vault root sit in a Pages section. Nesting inside a section stays the current file tree. A folder is still a page.
- **Inside a mini app on a phone, that app's tab bar replaces the Mindspace bottom bar.** The shell does not stack two bars. Back leaves the app and shows the Mindspace bar again.
- **PR #63 is not merged and not rebased for this work.** It is a React/Radix foundation based on `119ca02`, before Fitness Pal, and its description says not to merge it automatically. The Notion chrome stays in the Angular shell, which already has dialogs. Fitness Pal keeps the primitives in `app/fitness/ui/primitives.ts`. #63 can still land later as its own React-app change.
- **Shortcuts that already ship stay.** `Ctrl+\` splits the pane. `Ctrl+Shift+B` collapses the sidebar. `Ctrl+P` opens the command palette. `Ctrl+K` opens that same palette only when focus is outside a text field and the editor; inside the editor it remains the link command. `Ctrl+O` stays quick-open.
- **Web Home** is a column of recents and favorites, not a third sidebar mode. The vault root opens Home instead of taking over the screen with Fitness Pal (that takeover ends in N6, not in the plan PR).
- Mockup text that the generator got wrong is not binding: the M4 fat goal is not 50 g (the sample target is 60 g), the W3 breadcrumb is `Apps / Fitness Pal`, and the W4 footer hint is `Ctrl ↵`.

## Portable component export (2026-12-18)

- Portable bundle manifests carry `components`: one entry per live component block with its manifest and the source of the version it uses. Inline document definitions carry `manifest: null` because they have no registry manifest. A missing definition, instance file or pinned version is a per-block notice, never invented source; portable Markdown/HTML remains an inert placeholder and native JSON stays lossless.
- Library source inclusion needs vault files. MCP `export_document_bundle` collects the referenced instance files plus library definitions within the existing bounds, and the connected-document host supplies the same texts to the page UI zip export. A caller that supplies no files (the legacy two-argument `portableDocument`) gets a notice for each library block instead of a failed export.
- Whole-page components stay optional `.component.json` files opened in the component host. Ordinary documents keep their native editable/queryable path and are not migrated by this export.

## Conditional formatting (M8, 2026-12-18)

- Saved formatting is data, not styling code: a view stores at most 50 rules with a property, cell/row scope, a shared filter operator/value, a tone from the existing gray/blue/green/red set and an optional bold flag. `parseDatabase` validates the whole set (unique ids, known operators/tones/scopes) before rendering, so a malformed file fails as an invalid database instead of injecting styles.
- Resolution matches the filter engine exactly: `cellMatches` is the shared operator test extracted from `visibleRows`, so error cells never match, numeric cells compare numerically and dates compare in ISO order. The last matching rule decides the tone; bold survives when any matching rule requests it. A missing/removed property makes its rules inert because the evaluator returns an error cell for that property.
- Both table engines consume the same resolved formats: the document table marks formatted cells/rows with `data-format-tone`/`data-format-tone-row` attributes and an inline `var(--tag-*)` background using the existing theme variables (kept inline so the component stylesheet stays within its size budget), and the Community grid receives resolved records and applies them with `cellStyle`/`getRowStyle` (cell rule before row rule). No Enterprise conditional-formatting API is used or implied.
- This is one slice of the M8 query/action-engine item. Configurable summaries, group subtotals/aggregation and redo are still outstanding, so the MASTER checkbox for that item remains open.

## Configurable view summaries (M8, 2026-12-18)

- A summary is saved data on the view (`DbView.summaries`, at most 50): a property id plus one aggregate from count/sum/average/min/max. `parseDatabase` rejects unknown aggregates, empty ids/properties, duplicate ids and oversized sets before rendering, mirroring the conditional-formatting validation.
- Semantics are visible-rows only: the caller passes the already-filtered row set, count is that set's size, and numeric aggregates consider only finite numeric, non-error cells. An aggregate over no numeric values is null (shown as no value), never a fabricated 0; sum/average/min/max therefore distinguish 'none here' from a real zero.
- Presentation reuses one computed result set: the view controls show every configured summary for any view type, and the document-table footer shows configured summaries for a property instead of its previous default `Σ`/filled-count text. The default footer is unchanged for properties without configured summaries, and the Community grid keeps its existing behaviour (no Enterprise aggregation API is used or implied).
- This is the next slice of the M8 query/action-engine item. Saved compound filters, custom grouping/subtotals/aggregation, bulk edits beyond the existing slice and undo/redo remain outstanding, so the MASTER checkbox for that item remains open.

## Saved compound filter groups (M8, 2026-12-18)

- Compound filtering is one bounded level, not a filter tree: a view stores at most 10 groups (`DbView.filterGroups`), each with a unique id, an AND/OR mode and at most 20 shared-operator filters. `parseDatabase` validates the whole set before rendering, mirroring the formatting/summary validation.
- Evaluation is explicit and backward compatible: the legacy flat filters keep their existing all/any behaviour, then every group must also pass (AND across groups), with the group's own mode inside. An empty group passes vacuously. Existing saved views without groups evaluate exactly as before; no format migration is needed.
- Multi-sort needs no new storage: `DbView.sorts` is already an ordered list applied in priority order by the shared evaluator and edited in that order in View settings.
- This is the next slice of the M8 query/action-engine item. Custom grouping/subtotals/aggregation, bulk edits beyond the existing slice and undo/redo remain outstanding, so the MASTER checkbox for that item remains open.

## Group subtotals (M8, 2026-12-18)

- A group subtotal is saved data on the view (`DbView.groupSubtotals`, at most 10): the same property id plus aggregate (count/sum/average/min/max) shape as a summary. `parseDatabase` rejects unknown aggregates, empty ids/properties, duplicate ids and oversized sets before rendering, mirroring the summary validation.
- `viewGroupSubtotals` runs over the caller's visible rows and a caller-supplied group key, preserving first-seen key order, then reuses the shared summary engine per group: count is the group size, numeric aggregates ignore error/empty/non-numeric cells, and a group with no numeric values yields null rather than a fabricated zero. Views without group subtotals are unchanged; no format migration is needed.
- Presentation follows the existing board grouping: the database view keys groups by its Group property display value (or a single All records group when no Group property is set) and shows each board column's subtotals in its header. Preseeded empty option columns still show their zero count and simply have no subtotal values.
- This is the next slice of the M8 query/action-engine item. Bulk edits beyond the existing slice and undo/redo remain outstanding, so the MASTER checkbox for that item remains open.

## Multi-property bulk edits and redo (M8, 2026-12-18)

- Multi-property bulk edit is a second shared preview (`previewDatabaseBulkEdits`): 1–10 distinct bulk-editable properties for 1–500 selected rows, all parsed and validated before any row is mutated, applied as one revision-checked vault command. `changed` counts rows changed in at least one property, samples cap at 20 rows with per-property before/after, and a no-op keeps the exact source bytes. The single-property `previewDatabaseBulkEdit`, the REST `bulk-preview` route and the MCP `preview_database_bulk_edit` tool are unchanged; the multi path adds `POST /api/databases/bulk-edits-preview` and the `databaseBulkEditsPreview` data-engine operation.
- Redo has no new backend endpoint. After a successful undo the panel keeps the frozen before/after texts and submits a fresh command under a new key (`bulk-redo-<uuid>`) with the post-undo revision frozen as `expectedRevision`, reusing that same key/revision on retry after an interrupted response. The first redo attempt refuses when the current vault text is no longer exactly the pre-bulk text ("database changed since undo"), forcing a fresh preview instead of overwriting newer edits. A successful redo restores an undoable receipt.
- With this slice, conditional formatting, configurable summaries, saved compound filters, multi-sort (shared evaluator priority order), custom grouping/subtotals and bulk edits with undo/redo all run through shared engines, so the M8 query/action-engine MASTER item is complete and ticked. No Enterprise grid API is used or implied.
