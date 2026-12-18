# Mindspace implementation master plan

Single source of truth for implementation progress. Updated 26 November 2026. The Notion-style shell plan (N1–N7, not started in that document's PR) is [NOTION-UI.md](NOTION-UI.md). PR #26 merged as `4916679d13345954d85f521d46096d44bf4426a1`; its core release is the baseline, not full Coda/Notion parity. This plan supersedes the delivery/status tables in INTERACTIVE-DOCUMENTS.md; that document remains design background. Collaboration is not requested. Existing vaults and formats stay supported.

## Product direction — additive low-code component platform

The owner's latest direction supersedes the shell-migration framing: reusable React components are a native, extensible content type alongside Markdown, canvas, databases and drawings. Existing formats evolve in parallel. Component definitions are distinct from their instances; the built-in library and author-created components share the renderer/contracts. An Angular shell can host the platform; replacing the shell is not a prerequisite or the product goal.

| Slice | Scope | Current status / acceptance |
|---|---|---|
| CP1 | Shared definition/instance files, registry, native React host in pages/Markdown/canvas, editable declarative JSX, typed props/context bindings, publication/pins/recovery and MCP | Implemented on `feat/component-platform-foundation`; release checks and PR evidence are recorded with delivery. See `../connected-documents/COMPONENT-PLATFORM.md`. Full React JavaScript is not claimed. |
| CP2 | Expand the built-in React library: tables, forms, charts, maps, calendars and accessible layouts. Visual prop-schema editing, typed database/record queries, data pickers and reusable component composition | Next. Same definitions/instances and shared query/action semantics in every host. No duplicated page/database store. |
| CP3 | Full editable React JSX/TSX, hooks and approved bundled libraries, with a terminable logic runtime and typed capability/event bridge | Prototype and containment gates before release. A sandboxed frame alone is insufficient. No parent DOM/token/storage access or ambient network; serialized output, bounded renders and host-validated user-event actions. |
| CP4 | Low-code composition: events/shared state, forms/dashboards/record layouts, typed capabilities, schema-evolution diagnostics, component versions/pins/rollback and transactional multi-file SDK actions | Follow CP2/CP3. Rendering/effects cannot silently mutate data; explicit actions use the command service. Expose corresponding authoring operations through MCP. |
| CP5 | Component performance/virtualization, native asset packaging, portable dependency manifests, durable drafts/offline recovery and representative vault audits | Continuous gates; keep the existing Markdown/canvas contracts and device interaction. |

CP1 implementation is deliberately bounded: three starters, eleven trusted React built-ins, editable declarative JSX, text/number/checkbox props and native-page contexts. Arbitrary JavaScript, hooks/imports, nested custom component tags and database hooks remain CP2/CP3 work. The fixed containment probe is evidence for one boundary, not the full runtime.

## Delivery rules

Implement the milestones in dependency order, in reviewable branches/PRs. Every capability includes UI, storage contract, MCP discoverability and the same validation/calculation semantics. A checked item means working code and evidence, not a design sketch. Record the commit/PR, tests and limitations here after each milestone. Never buy an Enterprise licence, integration subscription or paid runtime merely to satisfy a checklist; use an existing licence if supplied, or document the Community/custom alternative. Do not silently convert or rewrite the owner's live vaults. New examples use synthetic data until the owner explicitly requests a migration.

Each feature must preserve desktop and 360×800/Capacitor operation, keyboard access, failure recovery, per-user/vault permissions, optimistic revisions and read-first navigation. Production-browser checks and the Android APK workflow are release gates. Rendering/formulas cannot mutate data; explicit authorized actions can operate in Read. Destructive actions use recoverable trash and explicit intent. Runtime imports, network and credentials are capabilities, never implicit ambient privileges.

## Status and sequence

| ID | Milestone | Dependencies | Status |
|---|---|---|---|
| M0 | Core connected pages, reading/link fixes, table layouts, Community grid, rich cells, scoped components, native maps and MCP | — | Complete: PR #26 merged |
| M1 | Advanced controls, forms and connected view bindings | M0 | Merged: PR #27 (`8104564`); local/GitHub/APK gates passed |
| M2 | Formula authoring, diagnostics and dependency tooling | M1 | Merged: PR #30 (`b49292c`). Main Android run 45018963999 passed checks and apk. |
| M3 | Explicit Markdown promotion, export fidelity and recovery | M0 | Merged: PR #31 (`c8e19e7`). Main Android run 45019838061 passed checks and apk. |
| M4 | Stable document/file/row references and vault index | M3 | Merged: PR #32 (`497f632`). Main Android run 45021707456 passed checks and apk. |
| M5 | Transactional actions and reliable recovery across files | M1, M4 | Merged: PR #33 (`87bc39a`). PR head run 45022590235 passed checks and apk. |
| M6 | Pure JavaScript calculation runtime | M2 | Merged: PRs #34–35 and #38 (`cf8bed6`, `3181577`). Author preview and containment prototype; formulas stay the default. |
| M7 | Rich component SDK and expanded JSX authoring | M4, M5, M6 | Merged: PR #37 (`933130e`). Main Android run 45029794699 passed checks and apk. Custom JSX stays closed. |
| M8 | Advanced database/grid capabilities | M1, M2, M4 | Partial: PR #39 merged (`761a042`), selection and clipboard copy. This branch adds validated scalar bulk edits/retry/undo; grouping/subtotals and exchange follow-ups remain. |
| M9 | Durable automations and reminders/actions | M5 | PR #40 integrated for merge: personal pause/resume and dismissal history; durable worker/retries remain |
| M10 | External integrations and per-user credentials | M5, M9 | Mock adapter and encrypted account credentials in PR #41 integrated for merge; real adapters/outbox remain |
| M11 | Shared shell contracts and offline durability | M3, M4, M5, M7 | Parity matrix in open PR #42; shell migration and durable offline drafts remain |
| M12 | Full product audit, accessible polish, documentation and example migrations | Every delivered milestone | Continuous; final release gate |

## 26 November reconciliation and next steps

Reviewed main `761a042`, merged PRs #30–39 and open PRs [#40](https://github.com/JayeshBhangale2001/trip-planner/pull/40), [#41](https://github.com/JayeshBhangale2001/trip-planner/pull/41), [#42](https://github.com/JayeshBhangale2001/trip-planner/pull/42). Closed PRs #30–39 are merged, not abandoned. Their implementations supersede the old local M4 work; do not reimplement stable IDs/indexing or transactions. Open PR heads passed Android workflows `45029033605`, `45028535536`, `45028798363`, respectively; this is evidence for those heads, not proof of integration with current main.

1. Reliability prerequisite: repair the page-copy preview invalidated by a same-vault polling reset. Snapshot/delta cursors must use change-log IDs consistently; vault content revisions remain separate. Preserve preview context only for the same account and stable vault ID, and recheck write permissions. Keep PR #31's diagram rendering and source comparisons.
2. Current M8 slice: validated bulk updates for selected stable row IDs. Preview a typed change, then submit one revision-checked command through M5; retain drafts on failure and reuse the receipt for retry/undo. Share validation with MCP. No Enterprise licence is implied.
3. Continue M8 grouping/subtotals and typed import/export as separate slices. Index refresh publishes a staged rebuild, and incremental single-file projection updates now cover the common one-file edit/move/delete case with the same revision checks.
4. Review/integrate #40–42 independently; do not duplicate their reminder history, mock credential store or parity matrix. M9 still needs durable execution/retry/DST semantics; M10 needs real authorized adapters; M11 needs route contracts, isolated durable drafts and actual shell parity.
5. M7 catalog and fixed containment probe are delivered, but arbitrary custom JSX and a capability bridge are still closed. Implement the typed bridge and its isolation gates before enabling author code. M6 preview is not full formula/runtime parity. M12 physical Android and representative vault audits remain release work.

Code review of the open work found two follow-up gates: #40 updates dismissal and inserts history separately, so durable automation needs an atomic history/cursor transaction; #41 uses default ASP.NET data-protection registration, so credential key persistence across deploys/instances must be demonstrated before real adapters depend on it. Neither prototype establishes the full milestone.

No production vault is migrated or rewritten by this reconciliation. Existing source documents stay authoritative.

## M1 — advanced controls, forms and connected views

- [x] One shared control schema/validator supports text, number, checkbox, date, select, multi-select, range and single/multiple record selectors. Preserve proper null/boolean/number/list types.
- [x] Options can come from a bound database with stable record IDs and calculated labels. Renamed records retain selection; deleted records display a missing-selection hint without silently changing stored values.
- [x] Explicit required/min/max/step and formula validation, visible/disabled conditions and readable inline errors. Conditional fields retain drafts when hidden and are excluded from submission while hidden. Duplicate field names are rejected.
- [x] Document forms reuse the same controls rather than treating every field as text; submit evaluates the same field rules in the shared engine/MCP. Invalid or disabled submissions do not write, and failures retain inputs.
- [x] Database/map/chart blocks accept a pure row-filter expression over page/control values and `Row.column-ID`/display names. Controls can drive several views; filtering never writes the source database or saved shared view.
- [x] Author these settings through ordinary panels, with JSON as an advanced option. Capabilities/docs/examples cover every new setting.
- Gate: reactive trip-region multi-select, exercise record selector, conditional numeric form fields, hidden-field/missing-reference/invalid-form checks and two views filtered by one control on desktop/mobile.

## M2 — formula tooling

- [x] Shared formula inspection returns dependency edges, stable IDs, inferred result/error, cycles, missing references and operation limits. Include nested blocks and computed database/rollup inputs.
- [x] Formula editor provides completion for properties, binding aliases, stable column IDs, controls, current/parent row and supported functions; readable type/position errors and preview use the actual evaluator.
- [x] Dependency inspector navigates to referenced blocks/columns and explains stale/missing values. Recompute subscriptions use dependency identities; clock-based functions have an explicit refresh policy.
- [x] Inline formula atoms and inline actions in rich text retain stable IDs, survive undo/export/import and respect Read/permissions. Markdown inline fields continue working.
- Gate: multi-hop page/table/parent formulas update together; cycles do not freeze the page; same diagnosis/result through UI and MCP.
- Inspector navigation, UTC-minute refresh and read-only MCP reports were already in PR #28. This follow-up adds component-version inspection, column focus, stale/missing explanations and subscription identities. Mounted pages and database grids recompute only affected consumers. Durable cross-restart index revisions remain M4; identities are tracked while the vault is open.
- Inline atoms preserve authoritative native JSON/clipboard/undo; portable Markdown import/promotion is explicitly M3. Database editor offers property/function insertion and static diagnostics. Native block settings offer keyboard completion and typed previews.

## M3 — explicit migration and portable export

- [x] Parse Markdown into native blocks preserving headings, rich text, lists/tasks, links/aliases, attachments, callouts, toggles and tables, with diagram/code source preserved. Unsupported source stays recoverable, with a conversion report.
- [x] Preview promotion before saving; source file stays intact, new native destination is create-only and link/asset references remain resolvable. No automatic dual writes.
- [x] Portable Markdown/HTML export retains rich text and a manifest/report for interactive features that cannot round-trip. Full native JSON/vault export retains all definitions and attachments.
- [x] MCP preview/create-only promotion/export/original-source recovery use the same limits and revisions. Unicode, nested structures, unknown HTML, malformed input and interrupted responses have regression coverage. Reversal returns to the untouched original; restoring recovered source to an occupied file remains a separate explicit revision-checked write.

- MCP preview/promotion/source-recovery/bundle operations and browser tests for stale/colliding targets and exact source/ZIP downloads are in PR #29. Mermaid and valid Excalidraw fences now promote to native diagram blocks. Invalid Excalidraw text stays an editable diagram source and is not drawn. The preview compares each block with its source. Portable Markdown exports the fence and does not reconstruct live actions/components. Local filesystem locks exclude browser races, not external editors. M5 remains the cross-file transaction/receipt gate.

## M4 — references and index

- [x] Introduce additive stable file/database IDs, a migration manifest and compatibility adapters for legacy path references. File moves, column renames and vault exports preserve relationships; conflicts require explicit repair.
- [x] Add a rebuildable SQLite projection for documents, blocks, fields, database rows, links and dependencies. Track source revisions; source files remain authoritative. Staged rebuild and corruption recovery are explicit operations.
- [x] Incremental single-file projection updates with the same revision checks. `refresh_vault_index_file` (HTTP `POST /api/vault/index/files/refresh`) re-projects one file by public id or path in a single transaction against the published index: the expected indexed revision must match (0 = not indexed yet), older source revisions and changed content at the same revision are refused, an identical retry is a no-op, and a path-only change is a move. `remove_vault_index_file` (HTTP `POST /api/vault/index/files/remove`) drops a deleted file's entry with the same check and is idempotent when absent. A missing or corrupt index still uses the staged rebuild/recover operations; source files are never rewritten.
- [x] Query API/MCP supports bounded pagination, selected columns, compound filters/sorts, related records, search and stale-index diagnostics. Enforce vault/user access before resolving IDs or querying.
- Gate: move/rename/export/reimport fixtures retain formulas, actions, rich cells and graph links; 10k/100k fixtures establish latency/memory baselines with bounded reads.

## M5 — transactions and recovery

- [x] A server command service handles the UI and MCP with typed input/output. Every file revision in the command is checked before the transaction writes.
- [x] Multi-file create/update/append/trash/restore operations commit together in one EF transaction. Per-actor/vault idempotency records store the request fingerprint and result. A reused key with different input is rejected. Receipts older than 30 days are removed, and 100 receipts are kept per actor and vault.
- [x] Action definitions still do not run when a page is rendered. Undo, recoverable file trash, occupied-path restore conflicts and the failed-command message are visible in the vault panel and MCP.
- Gate: a page, database and canvas are created together. A stale revision writes none of the command. Replaying the same key does not create a second copy. A reader and a different vault are rejected.
- Existing single-file document buttons still use `run_document_action` and the receipt stored in that file. Block and row trash inside a document stays on that path. A command does not call those buttons.

## M6 — isolated pure JavaScript calculations

- [x] Prototype a maintained interpreter on the server and a killable worker in the client. The server uses the existing Jint engine with statement, memory, timeout and recursion limits. The client terminates a worker that is running a fixed loop. This is not a Node VM and not an iframe.
- [x] Declared inputs only, JSON-compatible outputs/errors, a supplied UTC clock, a seeded random sequence, a runtime fingerprint, and the same statement/memory/timeout/recursion limits. Preview does not write. A repeated fingerprint returns the cached result.
- [x] The runtime id is `mindspace-js-1`. Formulas stay the default language. The preview can be cancelled in the page, and the server still stops a runaway calculation on its own limit.
- Gate: length, clock, and seeded-random previews match across calls. A loop stops and the vault file is unchanged. Undeclared inputs are rejected before execution. A full parity corpus against every formula function is not claimed.

## M7 — component authoring and SDK

Custom JSX stays closed. A capability bridge would need a separate logic worker, a typed message channel whose source is checked, no parent DOM or token access, no network or storage, a kill switch that terminates the worker, and stale-session rejection. An iframe alone does not meet that bar, so author JSX is not accepted.

The built-in catalog lists Card, Heading, Text, Badge, Button, Image, Stack, Columns, Value, Divider, and Link with roles and prop schemas. Button actions are stored and are not run by rendering. Unknown tags are still rejected.

The containment probe loads a fixed script in an iframe with `sandbox="allow-scripts"` and no `allow-same-origin`. A token in the parent `localStorage` is not visible inside the frame. Messages are accepted only from that frame. Removing the frame stops it.

Foundation slice: the typed bridge message protocol (`component-bridge.ts`) validates source-checked frames, session and kind, page/table/row capability references, action idempotency keys, bounded queries, vault-path asset references and JSON payloads with forbidden keys rejected. Read execution slice: `POST /api/components/bridge/read` executes `kind=read` only — it re-validates the envelope, session/id patterns and capability page/table references (vault paths or stable public ids), resolves pages through `NotePath` and tables through `Normalize`, and rejects traversal/scheme refs, binary files, row-scoped reads and extra read fields. Action execution slice: `POST /api/components/bridge/action` executes `kind=action` only — it requires a stored `actionId` and idempotency key, binds the action to the capability page (a native `.mindpage.json`, or a bound database target declared by that page), forwards a bounded object payload as stored-action inputs through the existing transactional action service with server-read revisions so a lost-response retry replays by idempotency key, and rejects trash operations without page confirmation. Query execution slice: `POST /api/components/bridge/query` executes `kind=query` only — it requires bounded non-URL query text, binds the query to a table capability (`.database.json` by vault path or stable public id; page/row capabilities are rejected), evaluates at most 1000 rows of the table's default view through the shared database query engine, returns at most 100 rows whose evaluated cells or stored values contain the query text (case-insensitive; an empty query returns the bounded first rows), and never writes. Subscribe execution slice: `POST /api/components/bridge/subscribe` executes `kind=subscribe` only — it re-validates the envelope and capability page/table references (page wins when both are present), rejects extra fields, and returns the bound file's current revision plus a deterministic subscription identity (`sub:{session}:{path}:{rowId}`, `*` when no row is bound) so a host detects changes by re-subscribing and comparing revisions; no push transport is added and delivery remains the host's job. Row subscriptions additionally require a table capability and an existing row id in that `.database.json`. All four kinds are now wired, so the first M7 item below is complete and author JSX stays closed.

Incremental catalog slice: `List` and `ListItem` extend the restricted catalog to 19 tags and render as `<ul>`/`<li>` in the trusted React renderer, with `ordered="true"` on List rendering `<ol>` (frontend catalog, renderer, synced MCP engine and backend catalog test updated together). This stays inside the restricted declarative parser — no arbitrary JSX, event handlers or scripts — so the M7 items below remain open.

Incremental catalog slice: `Table`, `TableRow`, `TableCell` and `TableHeaderCell` extend the restricted catalog to 23 tags and render as `<table>`/`<tr>`/`<td>`/`<th scope="col">` in the trusted React renderer (frontend catalog, renderer, synced MCP engine, document capabilities and backend catalog test updated together). This stays inside the restricted declarative parser — no arbitrary JSX, event handlers or scripts — so the M7 items below remain open.

Registry rollback slice: `rollbackLibraryComponent` republishes a retained previous snapshot (within the five-snapshot cap) as a new version with its source and property schema, keeping the current name, fallback and disabled state; the pre-rollback version is prepended to `previous`, so a rollback is itself reversible. Targets that are the current version or outside the retained window throw. This is library-level only — no MCP/UI wiring in this slice — so the M7 registry item below remains open (manifests, last-working versions, error boundaries and accessible sizing/focus are still outstanding).

Component error-boundary slice: `ComponentRenderer` now wraps its `Surface` tree in `ComponentErrorBoundary`, keyed by source so a changed source resets it. A render-phase throw inside a mounted subtree replaces only that mount with a fallback alert (the renderer's `fallback` prop, defaulting to "Component unavailable") instead of unmounting the host document; construction-time template/formula errors keep the existing host catch-and-fallback handling. This is the error-boundary part of the M7 registry item; manifests, last-working versions and accessible sizing/focus remain outstanding, so the item stays open.

Registry manifest slice: `componentManifest` derives a source-free manifest (`mindspace-component-manifest`) from a validated definition — id, name, runtime, version, disabled state, fallback, prop schemas, the retained version list, the last-working version and source length — and `parseComponentManifest` validates a serialized manifest (identity, typed prop defaults, strictly descending versions starting at the current version, last-working within the retained list) before it can be trusted at an import boundary. `componentManifests(files)` lists manifests with their paths using the shared registry, keeping malformed files as per-path errors. This is library-level only — no MCP/UI wiring in this slice — so accessible sizing/focus and reusable templates remain outstanding and the registry item below stays open.

Instance pin slice: `pinComponentInstance` pins an instance to the current or a retained previous version, validating the selected release and that the instance's props/bindings are still declared there, and `unpinComponentInstance` returns it to following the latest publication; neither mutates the original instance. `lastWorkingVersion` returns the newest release (current first, then retained previous snapshots) that still passes release validation and, when an instance is given, declares its props/bindings. `repairComponentInstance` keeps a working selection unchanged and otherwise re-pins an evicted or incompatible instance to that last-working version, throwing when none is compatible. This is library-level only — no MCP/UI wiring in this slice — so manifests, accessible sizing/focus and reusable templates remain outstanding and the registry item below stays open.

Accessible sizing/focus and reusable template slice: a definition may carry validated `presentation` metadata (sizing `auto|compact|standard|wide|full`, bounded `minHeight` 0-2000, `focusable`, `accessibleLabel`); `normalizeComponentPresentation`/`resolveComponentPresentation` apply defaults (auto, 0, false, definition name), `resolveComponentInstance` returns the resolved presentation, manifests record it (legacy manifests without it still parse with defaults), and publishing keeps it unless a draft replaces it. `ComponentRenderer` applies it to the mount surface (sizing width cap, min-height, a named `region` when labelled, `tabIndex` when focusable) and the library component host passes the resolved value through, so page/Markdown embeds use it. `componentTemplate` exports a reusable template pinned to a definition version with copied typed prop defaults and the resolved presentation; `instantiateComponentTemplate` creates independent instances with declared-only, type-checked prop/binding overrides, and `parseComponentTemplateFile`/`componentTemplates` validate and list template files with per-path errors. The registry item below stays open until the same component is verified end-to-end in pages, rich cells and dashboards.

Dashboard presentation wiring slice: app/dashboard composition resolving a `library:<id>` node now returns the definition's resolved accessible presentation as `componentPresentation` on the resolved node (distinct from a node's `presentation` JSX string), and the app-composition renderer passes it to `ComponentRenderer`, so the same library component carries its sizing/focus metadata into dashboards as well as pages/Markdown embeds. Native `ui.*` nodes and JSX-string presentations are unchanged. The registry item below stays open until the same component is also verified in rich cells end-to-end.

Rich-cell verification slice: a document-type cell opens its record page in the database record-peek dialog through the same connected-document host used for pages, so a library instance block inside a rich cell mounts through the shared component host and carries the definition's resolved accessible presentation exactly as in pages (and, via app composition, dashboards). A production browser test seeds a database document property whose record page embeds the counter instance and asserts the rendered value plus the compact, labelled, focusable presentation surface inside the record dialog on phone and desktop. With manifests, prop schemas, versions and rollback, last-working versions, instance pins, disable/recovery, error boundaries, accessible sizing/focus and reusable templates all verified across pages, rich cells and dashboards, the registry item below is complete. Legacy inline document components remain a separate definition type without registry presentation and are unchanged.

- [x] Typed contextual read/query/subscription/action APIs bind to approved page/table/row IDs and server-validated capabilities. Assets are references, not repeatedly embedded bytes.
- [ ] Expand JSX incrementally beyond the restricted parser only after containment is demonstrated. Bundle allowlisted dependencies; no arbitrary runtime package fetching or credentials in code. Keep a native declarative path for ordinary authors.
- [x] Registry supports manifests, prop schemas, versions, last-working versions, instance pins, disable/recovery, error boundaries, accessible sizing/focus and reusable templates. The same component can appear in pages, rich cells and dashboards.
- [ ] Whole-page components remain optional; ordinary documents stay visually editable/queryable. Import/export includes component manifests and source.
- Gate: a custom map/trip builder and gym widget react to shared properties; invalid code/unauthorized actions/timeouts recover without content loss on web/APK.

## M8 — database/grid depth

- [ ] Persist advanced layouts and local/shared view state explicitly; typed multiline editors, required/validation rules, reusable templates, linked detail panels and accessible keyboard navigation.
- [ ] Conditional cell/row formatting, summaries, saved compound filters, multi-sort, custom grouping/aggregation, bulk edits and undo/redo use shared query/action engines.
- [ ] Validated CSV exchange and supported clipboard behaviour; document the exact licence boundary for pivoting, Excel features, server-side row models and integrated charts. Implement custom product alternatives only with measured correctness/performance.
- [ ] Benchmark wide wrapping/auto-height, rich previews and large relations. Virtualize components; never mount an editor in every grid cell.
- Gate: column/row preferences survive reopen/device rotation and IDs/renames; 10k/100k keyboard/touch cases and exchange round-trips retain types and relations.

## M9 — durable automation

- [ ] Persist one-time/recurring schedules, record-change triggers, time zones/DST, enabled/disabled state, scope, missed-run policy, job history, retry/backoff and deduplication.
- [ ] Triggers call the same transactional action service. Avoid trigger loops, invalid formulas and repeated external effects; expose pause/cancel/retry and per-user quotas.
- [ ] Reuse the existing reminder infrastructure when appropriate; choose hosting/worker topology from actual workload without provisioning paid services implicitly.
- Gate: restarts, DST transitions, delayed jobs and transient errors recover predictably; owner can inspect each run through UI/MCP.

## M10 — integration adapters

- [ ] Versioned connector contracts expose declared reads/actions/triggers with per-user credentials encrypted server-side, scoped grants, disconnect/revoke and rate-limit/error handling.
- [ ] First adapters follow demonstrated user use cases. Provide a local/mock adapter and test harness before connecting production accounts. Sending email/messages or other external effects requires explicit user authorization.
- [ ] Integration secrets never reach custom component frames, formula inputs, exports, logs or MCP results. Document costs and provider-specific limitations.

## M11 — shared shell contracts and offline durability

- [ ] Build a route/auth/navigation/file-view parity matrix covering per-user vaults, OAuth consent, breadcrumbs/history, search, graphs/maps/canvas/drawings, reminders, sharing, appearance and Android Back/deep links.
- [ ] Extract shared route/workspace/command contracts for component hosts. Any optional shell refactoring must preserve deep links/preferences and rollback; it is not a component-platform dependency.
- [ ] Persist unsaved drafts and offline command intents durably per account/vault/device. Reconnect uses revisions/idempotency rather than blind overwrite; sign-out and account switching isolate/clear sensitive caches deliberately.
- [ ] Package static component assets with APK; document attachment/cache limits and map tile behaviour. Test network interruption, process restart, quota exhaustion and conflict recovery.

## M12 — continuous quality and completion ledger

For each milestone record: implemented tasks, PR/commit, validation commands/results, screenshots, schema/API/MCP changes, migration/recovery path, performance observations and remaining explicit limits. Run a final desktop/phone/Capacitor audit against copied gym/Explore World/architecture fixtures. Reconcile all promises into a finite supported-feature matrix; do not label unsupported or licensed work complete. Update help, examples and deployment notes only after behaviour exists.

## Execution ledger

- M0: merged PR #26, commit `4916679`; 369 unit, 89 backend, 100 browser and 32 production-browser checks; Android workflow 44908009315 passed. Core examples and exact limitations: ../connected-documents/README.md.
- M1: branch `feat/advanced-connected-documents`; implemented with 387 unit, 93 backend, 108 complete browser and 40 production-browser checks passing. Eight new browser scenarios cover desktop/mobile record IDs, shared filters, form validation/hidden drafts and failed database drafts across filter changes. MCP catalog: 73 tools. CI/review remain release gates. Guide: ../connected-documents/ADVANCED-CONTROLS.md.

## Latest delivery evidence

- M1 / PR #27 / `8c5f3b4`: 387 unit, 93 backend, 108 browser and 40 production-browser checks passed. GitHub run `44918851110` completed checks and Android APK assembly successfully. Merged after owner authorization.
- M2 core / PR #28 / `bebb220`: 415 unit, 97 backend, 116 full browser and 48 production-browser checks passed. Eight new desktop/360×800 scenarios cover actual previews, completions, read-mode inline actions, retained IDs, undo/redo and midnight refresh with zero writes. Node-view tests verify clipboard identity and permission refresh without updates. Three new read-only tools bring the real MCP catalog to 76. GitHub run `44921302636` completed checks/APK assembly successfully. Screenshots: `docs/screenshots/formula-inspector-{desktop,mobile}.png`. Fine-grained invalidation/component-template inspection remain explicit follow-ups above.

## Execution slices for the remaining advanced work

These are queued implementation slices, not claims of delivered functionality. Each slice lands with a shared contract, UI/MCP surface, migration/recovery notes and focused evidence. Preserve the gates above; a prototype that fails containment or data-integrity checks must not become a production capability merely to complete a checklist.

| Slice | Concrete implementation | Required evidence |
|---|---|---|
| M2.1 | Done in PR #30: active/pinned component expressions and instance properties are in the shared graph. Stored properties, dynamic names and missing runtime inputs are distinguished. Inactive versions stay listed and are not dependencies. | Same graph in UI and `inspect_document_dependencies`. |
| M2.2 | Mounted consumers invalidate by dependency identity, stored-value stamps and bound file text. Minute-clock refresh stays separate and does not write. The vault index now records source revisions; the open page still tracks identities in memory. | Multi-hop page/column updates; unrelated vault files do not rebuild a database grid. |
| M3.1 | Done in PR #31: Mermaid uses the strict renderer and Excalidraw uses the existing view-only editor when the scene is valid. Source over 100,000 characters stays recoverable. | Desktop and 360×800 preview; malformed scenes keep editable source. |
| M3.2 | Done in PR #31: the create-only preview lists each destination block beside its source. Unknown HTML stays inert. | Failed or partial creation cannot overwrite either side. |
| M4.1 | Done: `PublicId` is separate from the storage key, backfilled without content writes, and round-trips in `mindspace-identity.json`. Hash conflicts and duplicate ids fail unless repair is explicit. | Move keeps the id. A copy gets a new one. Reimport after delete restores it. |
| M4.2 | Done: resolve accepts `mf_…` or a legacy path, plus `#column` id or name. | Renamed columns still resolve by id. Missing targets do not rewrite files. |
| M4.3 | Done: SQLite projection stages then publishes. Recover quarantines a corrupt file and rebuilds. | Source text and revisions are unchanged by rebuild. |
| M4.4 | Done: bounded query/resolve/inspect/rebuild/recover API and MCP tools, plus the Manage vaults index panel. | Vault access is checked first. 10k/100k baselines are recorded above. |
| M5.1 | Done: `submit_vault_command` takes a key and create/update/append/trash/restore operations. UI and MCP call `CommandService`. Rendering a page does not run it. | A reader is rejected. Another vault name is rejected. |
| M5.2 | Done: one EF transaction writes the files, audit rows and receipt. The fingerprint is the operation list. A different input for the same key fails. | A stale page revision leaves the new canvas uncreated. Replaying the key does not write again. |
| M5.3 | Done: trash moves the file under `.trash/{publicId}/` and keeps that id. Restore stops when the original path is occupied. Undo writes the previous text only when every current revision still matches the receipt. | Occupied restore leaves both copies unchanged. |
| M6.1 | Done as a gate: Jint runs a fixed fixture list with statement, memory, timeout and recursion limits. The page terminates a worker stuck in a loop. Author source is rejected by omission. | Loop, recursion and allocation stop. A new engine does not keep a polluted prototype. fetch, process, require and XMLHttpRequest are absent. The vault file is unchanged. |
| M6.2 | Done: a `.calculation.json` definition stores source and declared inputs. Preview uses `mindspace-js-1`, a supplied UTC clock, and a seed. Formulas stay the default. | The same inputs return the same value and fingerprint. Cancel is available in the preview panel. A failed preview does not change the stored definition. |
| M6.3 | Done: `preview_calculation` is read-only and `write_calculation` stores the definition without running it. | Another vault is not opened by the preview. A calculation cannot write vault files. |
| M7.1 | Partial: the catalog lists the 11 restricted tags with roles and prop schemas. Charts, maps, events, and custom tags are not added. | Unknown tags still throw. Rendering a button does not run its action. |
| M7.2 | Closed: custom JSX stays off. A bridge would need a separate logic worker, a checked message channel, no parent DOM, token, storage, or network, a kill switch, and stale-session rejection. The containment iframe is not that bridge. | DOM/storage/token/network isolation, worker termination, message-source/channel validation, stale-session rejection and mobile parity. |
| M7.3 | Add version publish/pin/rollback, manifests, capability grants and component diagnostics. Every mutation uses M5 commands and expected revisions. | A component cannot silently widen its access, change another vault, bypass form rules or perform hidden destructive actions. |
| M8.1 | Done: `GRID-CAPABILITIES.md` lists Community behaviour. The UI package depends on `ag-grid-community` and does not import Enterprise. | No unlicensed Enterprise imports or misleading feature labels. |
| M8.2 | Partial: saved AND/OR filters already exist. PR #39 delivered keyboard/checkbox row selection and clipboard copy. This branch adds server-backed bulk edits with typed previews and receipt retry/undo. Grouping, subtotals, pivot and Excel remain follow-ups. | Copy does not write the database. A failed clipboard leaves the file unchanged. |
| M8.3 | Add pivot/summary/report views and richer charts, typed relations/rollups and calculated-column authoring with the shared query engine. | Deterministic UI/MCP results, stable view definitions and bounded large-data performance. |
| M8.4 | Design phone property sheets/cards and touch/keyboard equivalents for every grid command. | 360×800 and Capacitor checks; controls are reachable without relying on tiny hover targets or accidental horizontal page scrolling. |
| M9.1 | Store durable trigger definitions, timezone/recurrence rules, execution cursors and run history. Reuse existing reminder infrastructure. | DST, month boundaries, missed executions and restart recovery; explicit one-time versus recurring behavior. |
| M9.2 | Execute automation actions through M5 with deduplication, bounded retries, cancellation and readable failure states. | Duplicate delivery cannot duplicate writes; permission revocation stops subsequent runs. |
| M9.3 | Add per-page/database rule authoring, notification inbox, scheduling preview and MCP management. | Creating a rule explains its next run and authorized effects; disabled rules do nothing. |
| M10.1 | Add per-user encrypted credential storage and explicit connector capability grants; secrets never enter page/component source or MCP output. | Redaction, revocation, rotation, vault/account separation and export exclusions. |
| M10.2 | Add connector adapters and an execution outbox tied to M5/M9. External effects require an explicit authorized action/rule. | Mocked integration tests, retry/deduplication behavior and honest at-least-once limits where a provider lacks idempotency. No unsolicited live sends. |
| M11.1 | Document route, auth, vault, pane, editor, accessibility and Android parity contracts before replacing shell components. | Deep links, breadcrumbs, shared auth, account switching and existing file types retain current behavior. |
| M11.2 | Persist drafts and queued intents by account/vault/device identity, with source revisions and explicit conflict recovery. | Offline restart, quota exhaustion, revoked access and reconnect do not leak or discard another account's work. |
| M11.3 | Migrate shell surfaces incrementally to React through compatibility adapters; retain rollback until each parity slice passes. | Same desktop/mobile/production/APK gates; no parallel competing document stores or automatic Markdown/native dual writes. |
| M12.1 | Maintain a reproducible synthetic audit vault and a route/form/action inventory. Capture review screenshots and keyboard/touch/error-state coverage per delivered slice. | Keep functional failures, visual defects and unsupported features distinct; link each fix to its regression evidence. |
| M12.2 | Release only after the milestone's migration, recovery, permission, production-browser and Android checks pass. | Record remaining limitations and actual PR/CI results in this ledger; do not mark a planned capability complete. |

- M3 core / PR #29 merged as `f157990`. Native-export CI is green: PR run [44936607466](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/44936607466) and main run [44937440874](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/44937440874) both passed checks and apk. Evidence recorded on the PR: 445 unit / 100 backend / 124 browser / 56 production checks.

- M8 selection: the native table marks rows with Arrow keys or a checkbox, and the Community grid uses multi-row checkboxes. Copy selected writes visible values to the clipboard and does not save the database. Pivot, grouping, server-side row models and Excel stay unlicensed. Screenshots: `docs/screenshots/database-selection-{desktop,mobile}.png`. Validation: 452 unit tests, 118 backend tests after the catalog merge, the 10,000-row Community virtualization check, and the desktop and 360×800 selection checks.

- M7 catalog / PR #37 merged as `933130e`. PR head run [45029011281](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45029011281) passed checks and apk. Main run [45029794699](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45029794699) passed checks and apk. `inspect_component_catalog` lists the 11 built-in tags, roles, and prop schemas (93 tools). Custom JSX and the capability bridge stay closed. An iframe alone is not that bridge. Screenshots: `docs/screenshots/component-catalog-{desktop,mobile}.png`. Validation: 450 unit tests, 118 backend tests, and the desktop and 360×800 catalog panel.

- M7 probe: an opaque iframe with `sandbox="allow-scripts"` cannot read the parent token. Messages are accepted only from that frame. Removing the frame stops it. Custom JSX and the capability bridge stay closed. Screenshots: `docs/screenshots/component-containment-{desktop,mobile}.png`. Validation: 449 unit tests and the desktop and 360×800 probe.

- M6 authoring / PR #35 merged as `cf8bed6`. PR head run [45024953596](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45024953596) passed checks and apk. Main run [45025759426](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45025759426) passed checks and apk. `preview_calculation` and `write_calculation` use runtime `mindspace-js-1` (92 tools). Declared inputs, a UTC clock, and a seed make the fingerprint. The same fingerprint is cached. A loop stops and the vault file is unchanged. Saving a definition does not execute it. Formulas stay the default. Screenshots: `docs/screenshots/calculation-preview-{desktop,mobile}.png`. Validation: 448 unit and 117 backend tests.

- M6 prototype: `inspect_js_prototype` runs a fixed Jint fixture list and does not accept author source (90 tools). A loop, recursion and a large allocation stop. Main run [45026795340](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45026795340) failed because a slow host raised `TimeoutException` from the loop fixture. That exception is now contained as a timeout. Main run [45028286228](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45028286228) passed checks and apk for that fix. The next engine does not see a polluted prototype. Host APIs are absent. The page terminates a worker that is stuck in a loop. Formulas remain the calculation language. Screenshots: `docs/screenshots/js-prototype-{desktop,mobile}.png`.

- M5 / PR #33 merged as `87bc39a`. PR head run [45022590235](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45022590235) passed checks and apk. Main run [45023498204](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45023498204) is the workflow for that commit. One command creates or updates up to 20 files in a single database transaction. Receipts are kept for 30 days, with at most 100 per actor and vault. MCP adds `submit_vault_command`, `list_vault_commands`, `undo_vault_command` and `list_vault_trash` (89 tools). Trash keeps the public id. Undo and occupied restore write nothing when a revision does not match. Single-file document buttons still use their own in-file receipt. Validation: 448 unit, 114 backend, and the new desktop and 360×800 command panel checks. Screenshots: `docs/screenshots/vault-commands-{desktop,mobile}.png`.

- M4 / PR #32 merged as `497f632`. PR head run [45020763000](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45020763000) and main run [45021707456](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45021707456) passed checks and apk. Public file ids, identity manifest, legacy path and column adapters, and a rebuildable SQLite projection. Source files stay authoritative. MCP adds `inspect_vault_index`, `resolve_vault_reference`, `query_vault_index`, `rebuild_vault_index` and `recover_vault_index` (85 tools). 10k baseline: build 368 ms, 50-row query 17 ms, 36,523,264 bytes allocated. 100k baseline: build 1,989 ms, query 24 ms, 355,544,160 bytes allocated. Validation after merging main: 448 unit, 109 backend, and 58 production-browser checks. Screenshots: `docs/screenshots/vault-index-{desktop,mobile}.png`. A full projection refresh is a staged rebuild, not a single-file patch.

- M3 follow-up / PR #31 merged as `c8e19e7`. Main Android run [45019838061](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/45019838061) passed checks and apk. Mermaid fences promote to native diagram blocks and render with the strict Mermaid renderer. Valid Excalidraw scenes promote and render view-only; invalid scenes stay editable source and are not drawn. The create-only preview compares each block with its source. Portable Markdown writes the fence again. Screenshots: `docs/screenshots/markdown-promotion-{preview-,}{desktop,mobile}.png`. Validation before this merge update: 446 unit, 100 backend, 124 browser and 56 production checks. Diagram source over 100,000 characters stays recoverable. Actions and components are still not reconstructed from portable Markdown.

- M2 follow-up: active/pinned component templates are in the same dependency graph; inactive versions are listed and do not create dependencies. The inspector explains missing, stale and current values, and Open source focuses the block or database column. Subscriptions use stable dependency identities. Clock refresh stays separate from document writes. Database grids ignore unrelated vault files, and a save that is already in flight queues the newer edit instead of dropping it. Screenshots: `docs/screenshots/formula-inspector-{desktop,mobile}.png`. Validation: 447 unit, 101 backend, 124 browser (desktop and 360×800) and 56 production checks. Community-grid column headers are virtualized, so Open source opens the database file there. Durable index revisions remain M4. Physical-device checks remain a device-level gate.

### 26 November continuation — sync recovery and M8 bulk edits

- Reliability: snapshot/delta cursors consistently use change-log IDs, including batches and interleaved vaults; stale/future cursors reset to a usable snapshot. Folder/file moves publish old-path removals as well as new paths. A same-account/same-ID refresh preserves an open copy preview; different vault identities and permission downgrades still prevent writes. “Promote page” is labelled “Create interactive copy”. Diagram/source comparison work from #31 is retained.
- M8: native and Community table selections can preview and set one writable property across 1–500 stable row IDs. Shared validation rejects invalid numbers/dates/checkboxes/options, missing records, duplicate IDs, empty titles and calculated/rich/relation/file fields. Preview shows changed count and up to 20 named samples; unchanged records keep timestamps.
- Database file revisions are now EF concurrency tokens: the revision predicate is enforced by the SQL update/delete, not only a preflight read. The regression reproduced an overwrite from a stale tracked row before the fix; the fixed command rolls back its other file creation too. Ordinary file saves return the latest conflict revision/text. The existing revision column is reused, so no storage migration is required.
- The explicit apply uses the existing M5 command service with a frozen operation and idempotency key. Interrupted-response retry replays that exact payload. Undo uses the same revision-checked receipt mechanism; a newer edit prevents undo. Inputs survive validation and write errors. Server vaults only in this slice; local-folder mutation receipts are not claimed.
- MCP: `preview_database_bulk_edit` is read-only and returns a typed preview plus frozen operations. Submit through `submit_vault_command`, retry the original operations/key, and undo through `undo_vault_command`. Catalog has 94 tools on this branch. Actual OAuth transport tests cover reader-preview/writer-submit and another account's denial.
- Limits: 2,000,000 source characters, 10,000 input characters, 500 selected IDs, one property per preview. Relations, files, rich cells and computed values require their existing specialised editors. This is a first-party Community-compatible operation, not an Enterprise range/fill/pivot feature. Grouping/subtotals and typed CSV exchange are next; #40–42 remain separate open work.
- Local evidence: 485 frontend unit tests, 125 backend tests (including real HTTP/OAuth MCP validation and concurrent-writer rollback), 3 diagram converter tests and 8 focused desktop/360×800 bulk checks passed. The PR records the final full production-browser and Android workflow results; branch checks must pass before release. Physical Android interaction remains a device-level gate. Screenshots: `docs/screenshots/database-bulk-preview-{native,community}-{desktop,mobile}.png` and refreshed page-copy previews.

## PR #40 integration

- M9 reminders: `set_reminder_enabled` pauses or resumes a personal reminder without editing the page. `list_reminder_runs` returns dismissal history for that account (96 tools after integration with #43). The same occurrence is stored once. Delivery stays on the signed-in device. There is no server worker and no external send. Screenshots: `docs/screenshots/reminders-{desktop,mobile}.png`. Validation: 449 unit tests, 118 backend tests, and the desktop and 360×800 reminder panel.

## PR #41 integration

- M10 mock connector: `list_connectors`, `save_connector_credential`, `disconnect_connector`, and `invoke_mock_connector` (100 tools after integration with #40 and #43). The stored value is data-protected ciphertext. Invoke reports the secret length and does not send it. Screenshots: `docs/screenshots/connector-credential-{desktop,mobile}.png`. Validation: 449 unit tests, 119 backend tests, and the desktop and 360×800 connector panel.

## PR #42 integration

- M11 parity matrix: `docs/plans/PARITY-MATRIX.md` is the gate before a React shell. It lists the production specs on this commit and leaves connection routes, unknown-path redirects, offline drafts, and physical-device checks unverified. The shell file is unchanged.

PR #43 is merged as `fd727d5`. This integration retains all reminder, connector, catalog, selection, bulk-edit, revision/concurrency and synchronization changes. The final catalog contains 100 tools. No React shell replacement or offline draft implementation is implied.

## Component-platform foundation delivery

- CP1 adds `.component.json` definitions and `.component-instance.json` instances. One shared React renderer serves existing page-local templates and the library host. Instances mount in native blocks, Markdown reading/live-editor atoms and ordinary canvas file cards. No vault migration or JSON Canvas node-type change.
- JSX/property drafts preview locally; publication is explicit and revision checked. Definitions preserve identity, automatically advance versions and retain five source/schema snapshots. Instances can pin versions, bind native-page fields and be disabled. Duplicate identities, broken contexts and unsupported source produce recoverable hints.
- Native actions are explicit clicks through the existing server action implementation and its optimistic revisions/receipt replay. Rendering/publishing never executes actions. Contexts, registry and files stay in the approved vault.
- New MCP operations: `list_component_library`, `read_component_file`, `write_component_file`; the existing catalog supplies an example/starter contract. Total catalog 103. Existing file/command tools provide move/export/trash/restore.
- Local validation: 508 frontend unit tests, 134 backend tests, all 106 production-browser scenarios (desktop and 360×800), production build and diagram converter tests passed. Coverage includes typed bindings, schema-aware pins, duplicate IDs, JSX rejection, move preservation, actual OAuth/HTTP calls and one-time action replay. Screenshots and Android workflow results are attached to the PR.
- Remaining limits and the next CP2/CP3 work are explicit above and in the component-platform guide. In-session draft recovery is implemented; process-durable offline drafts are not.

## Fitness application delivery track

The owner approved an application experience rather than another static gym dashboard. The old PPL content is archived. See `docs/connected-documents/FITNESS-APP.md` for the F1 contract and limits.

- **F1 (this branch):** registered React app recipe, app/builder navigation, Today and Diary, manual food-entry CRUD, dated targets, serving-scaled totals, revision/receipt-based retries and undo, session-scoped pending-request recovery, matching MCP recipe/read/prepare operations. Native databases remain authoritative. Two tabs only; no placeholder workout/progress screens.
- **F2:** template versus performed-session/set model, resumable workout logging, previous performance and rest timers that survive backgrounding.
- **F3:** measurements, dated goal management and accessible progress charts.
- **F4:** broader reusable component/data SDK authoring, custom navigation recipes and isolated full JSX/hooks runtime.
- **F5:** configured nutrition/barcode providers, optional device integrations and physical Android/offline verification.

F1 local validation passed: 527 frontend tests, 137 backend tests, production build, diagram converter and all 118 production-browser scenarios (including 12 new desktop/360×800 diary flows). Android CI is recorded on the PR for its final head. It does not claim durable offline form drafts, indexed large-history queries, workouts, charts, water logging or an external food catalog.

## Fitness Pal — status (10 Dec 2026)

The owner wants a MyFitnessPal-style Android app, with ChatGPT logging food through MCP. That plan is [FITNESS-PAL.md](FITNESS-PAL.md). It replaces F2–F5 and the composed Gym app (#61) as the fitness product. Those screens stay in the repo until a later, reversible hide. The Explore app (#62) is not the fitness product and is not deleted by this plan.

FP1–FP5 landed in PR #67 (`ce2c89f`), MCP App inline cards in PR #68 (`620c3f4`), and the follow-up Fitness Pal review fixes PR addresses USDA header authentication, duplicate serving labels, snackbar Undo, shared Mindspace theming, Diary equation operators, and `360x800` clearance. N4–N7 have since landed: N4 in PR #75 (`1e8a8e6`), N5 in PR #76 (`3d1a739`), N6 in PR #80 (`7b4f567`), and N7 in PR #79 (`7129570`) with its inbox remainder in PR #81 (`a1b0af2`). Still open: moving off the free Render Postgres (`mindspace-db`), whose free-plan expiry was 13 Dec 2026 and has passed. The Fitness vault already points its `DATABASE_URL` at a free Neon Postgres (see `ASSUMPTIONS.md`), but the repo docs do not confirm that the Render database itself was migrated or removed, so verify that in the Render dashboard rather than assuming it is done.

## Generic application platform — active direction

The owner requested a saved plan and implementation of apps composed from small reusable components, with inheritance and per-instance JSX customization. `docs/plans/APPLICATION-PLATFORM.md` is the ordered plan and delivery ledger. AP1 starts with stored compositions and a generic renderer/builder; AP2 expands typed record/forms/actions, AP3 definition authoring, AP4 real app compositions and AP5 hardening. Preserve v1 Gym and its data until an explicit validated conversion is available. App recipes are transitional, not the target architecture.

AP3's first native-definition slice is implemented after merging #53: static instance promotion, stable preset references, native reuse, versioned publication/pins/dependencies and atomic command/MCP parity. The ordered follow-up is visual component/slot insertion and arrangement, then repeated row trees and style tokens. See `APPLICATION-PLATFORM.md` and `../APP-COMPONENT-DEFINITIONS.md` for precise supported contracts and deferred work.

AP3 native tree/container authoring follows merged #54: shared insert/move/remove/layout edits; visual outline, typed native/variant/preset insertion and keyboard/touch arrangement; explicit responsive grid columns and stack spacing; guarded preview/publication and `prepare_app_structure` MCP parity. See `../connected-documents/APP-STRUCTURE.md`. Next is bounded repeated-row component composition, then style tokens and multi-launcher embedding, as ordered in `APPLICATION-PLATFORM.md`.

AP3 bounded repeated rows are merged in PR #56 (`c858eac`). #55 (`6bd6634`) is visual structure authoring. Row slots, scoped presentation bindings, native field-value rendering, existing CRUD/paging, designer templates and native preset reuse are in `../connected-documents/APP-ROWS.md`. Workflow [46346146493](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46346146493) passed checks and the APK job. The APK job records the assembled file's digest and keeps artifact upload best-effort with a 5-day retention, because account artifact storage was over quota.

The three slices after rows are merged. Each main workflow passed checks and the APK job:

- PR #57 (`be2a26f`) — design tokens for pages, components, and published apps. Workflow [46349335482](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46349335482). Local evidence: 792 frontend tests, 188 backend tests, and desktop/360×800 style scenarios.
- PR #58 (`362c3c9`) — read-only publication previews. Workflow [46351416867](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46351416867). Local evidence: 794 frontend tests, 189 backend tests, and desktop/360×800 preview scenarios.
- PR #59 (`fa951c2`) — multiple apps per vault, with switching, write-limited apps, and a read-only embed. Workflow [46353149605](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46353149605).

Real application builds (AP4) delivered the Gym food composition (#61, `214dd0b`) and the Explore World composition (#62, `119ca02`). The owner paused further composition work on 6 Dec 2026. The next product plan is [FITNESS-PAL.md](FITNESS-PAL.md): a dedicated diary app, not another composed Gym screen. Study templates and AP5 hardening stay parked. Full executable JSX stays gated on capability isolation.

## Notion-style shell (10 Dec 2026)

Jayesh approved a Notion-like navigation pass for the web app and the Android APK. The plan, mockups, and milestone acceptance criteria are in [NOTION-UI.md](NOTION-UI.md). N1 through N7 are one PR each, after that plan. They restyle the Angular shell and the existing Tiptap editor. They do not merge PR #63, do not change MCP tool code, and do not rewrite vault files. Record each milestone here when it merges.

- **N1** (PR #70, `007a502`) — Notion-style web sidebar sections, 45 px top bar, Home/Inbox/Trash boards, Apps list, and page actions overflow menu.
- **N2** (PR #72, `3deac35`) — Notion page header spacing (`40 px` web / `32 px` phone), grouped slash menu (`Basic blocks`, `Mindspace`, `Media`, `Advanced`), and selection toolbar.
- **N3** (PR #73, `9a29232`) — `Ctrl+K` / `Ctrl+P` two-pane command palette with live note preview and workspace actions.
- **N4** (PR #75, `1e8a8e6`) — Mobile Home (`Recents` scroller cards, `Favorites`, top-level folder grouped `Pages` tree, `Apps`), `Inbox` view with count badge, 4-item bottom bar (`Home / Search / Inbox / New`), drawer `Settings` entry, and removal of bottom-bar Settings + floating FAB.
- **N5** (`feat/notion-n5`) — Mobile page top bar (`Back` + parent crumb + star + `"..."`), upgraded drawer (vault switcher, search, Home, Inbox, Favorites, tree, Apps, Settings, Compose), Search screen with filter chips & recent searches, and Visual-mode keyboard formatting toolbar (`hidden in Read/Source`).
- **N6** (PR #80, `7b4f567`) — Mini apps hosted on their own pages inside the workspace/mobile shell (`Apps/Fitness Pal.md`, `Apps/Fitness Diary.md`, `Apps/Gym.md`, `Apps/Explore World.md`, `Apps/Personal Hub.md`, `Apps/Expenses.md`); first open of a pre-N6 app entry creates its page; slash commands insert app-page embeds.
- **N7** (PR #79, `7129570`, theme; inbox remainder in this PR) — System/light/dark theme with the dark token pass and status-bar colour. The inbox badge now counts due reminders + unseen mentions (cross-page wikilinks/block references computed client-side from vault text) + unseen app notices (successful installs and vault notices/errors recorded locally per vault); opening the inbox snapshots and marks them seen. Empty states for favorites, inbox, trash, vault and search were already in place from N1/N4/N5.
