# Mindspace implementation master plan

Single source of truth for implementation progress. Updated 21 November 2026. PR #26 merged as `4916679d13345954d85f521d46096d44bf4426a1`; its core release is the baseline, not full Coda/Notion parity. This plan supersedes the delivery/status tables in INTERACTIVE-DOCUMENTS.md; that document remains design background. Collaboration is not requested. Existing vaults and formats stay supported.

## Delivery rules

Implement the milestones in dependency order, in reviewable branches/PRs. Every capability includes UI, storage contract, MCP discoverability and the same validation/calculation semantics. A checked item means working code and evidence, not a design sketch. Record the commit/PR, tests and limitations here after each milestone. Never buy an Enterprise licence, integration subscription or paid runtime merely to satisfy a checklist; use an existing licence if supplied, or document the Community/custom alternative. Do not silently convert or rewrite the owner's live vaults. New examples use synthetic data until the owner explicitly requests a migration.

Each feature must preserve desktop and 360×800/Capacitor operation, keyboard access, failure recovery, per-user/vault permissions, optimistic revisions and read-first navigation. Production-browser checks and the Android APK workflow are release gates. Rendering/formulas cannot mutate data; explicit authorized actions can operate in Read. Destructive actions use recoverable trash and explicit intent. Runtime imports, network and credentials are capabilities, never implicit ambient privileges.

## Status and sequence

| ID | Milestone | Dependencies | Status |
|---|---|---|---|
| M0 | Core connected pages, reading/link fixes, table layouts, Community grid, rich cells, scoped components, native maps and MCP | — | Complete: PR #26 merged |
| M1 | Advanced controls, forms and connected view bindings | M0 | Implemented: PR #27; local gates + GitHub checks/APK passed, review pending |
| M2 | Formula authoring, diagnostics and dependency tooling | M1 | Core implemented on feat/formula-diagnostics: 415 unit / 97 backend / 116 browser / 48 production checks passed; CI/review pending; targeted invalidation remains open |
| M3 | Explicit Markdown promotion, export fidelity and recovery | M0 | Planned |
| M4 | Stable document/file/row references and vault index | M3 | Planned |
| M5 | Transactional actions and reliable recovery across files | M1, M4 | Planned |
| M6 | Pure JavaScript calculation runtime | M2 | Planned, runtime prototype required |
| M7 | Rich component SDK and expanded JSX authoring | M4, M5, M6 | Planned, containment gate required |
| M8 | Advanced database/grid capabilities | M1, M2, M4 | Planned, licence matrix applies |
| M9 | Durable automations and reminders/actions | M5 | Planned |
| M10 | External integrations and per-user credentials | M5, M9 | Planned |
| M11 | React shell migration and offline durability | M3, M4, M5, M7 | Planned, parity matrix required |
| M12 | Full product audit, accessible polish, documentation and example migrations | Every delivered milestone | Continuous; final release gate |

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
- [ ] Dependency inspector navigates to referenced blocks/columns and explains stale/missing values. Recompute subscriptions use dependency identities; clock-based functions have an explicit refresh policy.
- [x] Inline formula atoms and inline actions in rich text retain stable IDs, survive undo/export/import and respect Read/permissions. Markdown inline fields continue working.
- Gate: multi-hop page/table/parent formulas update together; cycles do not freeze the page; same diagnosis/result through UI and MCP.
- Implemented inspector source navigation, UTC-minute refresh and read-only MCP reports. Fine-grained invalidation by stable dependency identity remains open and will connect to M4’s durable index; current subscriptions recompute the affected mounted page/database from source changes. Component-template dependency introspection and cross-file identities also remain follow-up work.
- Inline atoms preserve authoritative native JSON/clipboard/undo; portable Markdown import/promotion is explicitly M3. Database editor offers property/function insertion and static diagnostics. Native block settings offer keyboard completion and typed previews.

## M3 — explicit migration and portable export

- [ ] Parse Markdown into native blocks preserving headings, rich text, lists/tasks, links/aliases, attachments, callouts, toggles, tables and supported diagrams. Unsupported source stays recoverable, with a conversion report.
- [ ] Preview promotion before saving; source file stays intact, new native destination is create-only and link/asset references remain resolvable. No automatic dual writes.
- [ ] Portable Markdown/HTML export retains rich text and a manifest/report for interactive features that cannot round-trip. Full native JSON/vault export retains all definitions and attachments.
- [ ] Import/export and revert operations are callable from MCP with the same limits and revisions. Test Unicode, nested structures, unknown HTML, malformed input and interrupted saves.

## M4 — references and index

- [ ] Introduce additive stable file/database IDs, a migration manifest and compatibility adapters for legacy path references. File moves, column renames and vault exports preserve relationships; conflicts require explicit repair.
- [ ] Add a rebuildable SQLite projection for documents, blocks, fields, database rows, links and dependencies. Track source revisions; source files remain authoritative. Rebuild, incremental update and corruption recovery are explicit operations.
- [ ] Query API/MCP supports bounded pagination, selected columns, compound filters/sorts, related records, search and stale-index diagnostics. Enforce vault/user access before resolving IDs or querying.
- Gate: move/rename/export/reimport fixtures retain formulas, actions, rich cells and graph links; 10k/100k fixtures establish latency/memory baselines with bounded reads.

## M5 — transactions and recovery

- [ ] A server command service handles the UI, MCP and component action bridge with typed input/output schemas; all referenced source/target revisions are checked in the same transaction.
- [ ] Multi-file create/update/append/trash/restore operations commit together in the existing EF/SQLite transaction. Per-user/vault idempotency records include request fingerprints, results and retention policy; a reused key with different input is rejected.
- [ ] Action definition and execution remain separate. Audit entries, undo/compensating actions, recoverable file/record/block trash, restore conflicts and failed-batch diagnostics are visible in UI/MCP.
- Gate: trip creation across database/page/canvas either completes or leaves nothing partial; lost responses and concurrent submissions create no duplicates; unauthorized references cannot cross vaults.

## M6 — isolated pure JavaScript calculations

- [ ] Prototype a maintained interpreter/runtime that runs in a killable worker/client and bounded server process/runtime; a generic Node VM or an iframe alone is insufficient.
- [ ] Declared inputs only, JSON-compatible outputs/errors, deterministic clock/random policy, dependency reporting, execution/recursion/memory/source limits and explicit cache invalidation. No DOM, storage, network, secrets, imports or writes.
- [ ] Version/runtime fingerprints keep UI/backend/MCP results compatible; preserve bounded formula mode as the default and offer cancellation/diagnostics.
- Gate: infinite loop, recursion, allocation, prototype escape and forbidden API fixtures terminate safely without blocking the document or API; representative calculation parity corpus passes.

## M7 — component authoring and SDK

- [ ] Typed contextual read/query/subscription/action APIs bind to approved page/table/row IDs and server-validated capabilities. Assets are references, not repeatedly embedded bytes.
- [ ] Expand JSX incrementally beyond the restricted parser only after containment is demonstrated. Bundle allowlisted dependencies; no arbitrary runtime package fetching or credentials in code. Keep a native declarative path for ordinary authors.
- [ ] Registry supports manifests, prop schemas, versions, last-working versions, instance pins, disable/recovery, error boundaries, accessible sizing/focus and reusable templates. The same component can appear in pages, rich cells and dashboards.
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

## M11 — React shell and offline durability

- [ ] Build a route/auth/navigation/file-view parity matrix covering per-user vaults, OAuth consent, breadcrumbs/history, search, graphs/maps/canvas/drawings, reminders, sharing, appearance and Android Back/deep links.
- [ ] Extract shared route/workspace/command contracts before switching the shell. Migrate one surface at a time, preserve deep links and stored preferences, and retain rollback until parity passes.
- [ ] Persist unsaved drafts and offline command intents durably per account/vault/device. Reconnect uses revisions/idempotency rather than blind overwrite; sign-out and account switching isolate/clear sensitive caches deliberately.
- [ ] Package static component assets with APK; document attachment/cache limits and map tile behaviour. Test network interruption, process restart, quota exhaustion and conflict recovery.

## M12 — continuous quality and completion ledger

For each milestone record: implemented tasks, PR/commit, validation commands/results, screenshots, schema/API/MCP changes, migration/recovery path, performance observations and remaining explicit limits. Run a final desktop/phone/Capacitor audit against copied gym/Explore World/architecture fixtures. Reconcile all promises into a finite supported-feature matrix; do not label unsupported or licensed work complete. Update help, examples and deployment notes only after behaviour exists.

## Execution ledger

- M0: merged PR #26, commit `4916679`; 369 unit, 89 backend, 100 browser and 32 production-browser checks; Android workflow 44908009315 passed. Core examples and exact limitations: ../connected-documents/README.md.
- M1: branch `feat/advanced-connected-documents`; implemented with 387 unit, 93 backend, 108 complete browser and 40 production-browser checks passing. Eight new browser scenarios cover desktop/mobile record IDs, shared filters, form validation/hidden drafts and failed database drafts across filter changes. MCP catalog: 73 tools. CI/review remain release gates. Guide: ../connected-documents/ADVANCED-CONTROLS.md.

## Latest delivery evidence

- M1 / PR #27 / `8c5f3b4`: 387 unit, 93 backend, 108 browser and 40 production-browser checks passed. GitHub run `44918851110` completed checks and Android APK assembly successfully. Open for review.
- M2 core / `feat/formula-diagnostics`: 415 unit, 97 backend, 116 full browser and 48 production-browser checks passed. Eight new desktop/360×800 scenarios cover actual previews, completions, read-mode inline actions, retained IDs, undo/redo and midnight refresh with zero writes. Node-view tests verify clipboard identity and permission refresh without updates. Three new read-only tools bring the real MCP catalog to 76. Screenshots: `docs/screenshots/formula-inspector-{desktop,mobile}.png`. Fine-grained invalidation/component-template inspection remain explicit follow-ups above.
