# Mindspace application platform

Status: implementation started · 26 November 2026

The approved shadcn/ui visual system and full React authoring follow-up are tracked in [SHADCN-REACT-PLATFORM.md](SHADCN-REACT-PLATFORM.md). Its foundation preserves these app/data contracts; it does not enable arbitrary stored JavaScript.

## Product contract

Mindspace is a daily workspace for writing, studying, organizing data and using personal applications. Apps are stored compositions of shared components, queries, state and actions. Gym, expenses, trips and tasks are templates, not special cases embedded in the platform renderer. Existing Markdown, canvas, databases and native documents remain supported.

A visual builder and MCP edit the same versioned app documents. Everyday use remains separate from authoring. Shared design tokens, accessibility and interaction conventions give every application a recognizable Mindspace experience.

## Architecture

1. **Content and data:** native pages, Markdown, attachments, databases, relations and formulas. Application records remain native data rather than hidden JSON inside a screen component.
2. **Component registry:** reusable layouts, text, controls, records, forms and visualizations, each with typed properties, slots, events and capabilities. Existing vault-local `.component.json` definitions remain reusable React-rendered JSX content.
3. **Inheritance:** platform component → reusable variant → instance. Resolve defaults, variant overrides, instance properties and explicit data/state bindings in that order. A local JSX override affects only that instance. Reset reveals inherited configuration. Reuse requires an explicit promotion/publish action.
4. **Composition:** `Mindspace.app.json` version 2 stores screens, navigation, component trees/slots, variant definitions, query plans, state defaults and named actions. Version 1 fitness recipes remain supported during incremental adoption; there is no automatic vault rewrite.
5. **Data SDK:** bounded typed queries and aggregations, then transactional record mutations and validated forms. Components receive explicit values and capabilities, not account tokens or unrestricted vault access.
6. **State and events:** shared selected date/current record/filters; predictable action dispatch. Rendering, validation, preview and publication never execute writes.
7. **Runtime:** one trusted React renderer for first-party composition nodes and the existing declarative JSX renderer for customized presentation. Full JavaScript/hooks/imports require a later isolated, terminable runtime and capability bridge.
8. **MCP:** discover component/schema contracts; read, validate, edit and publish app definitions; query data; prepare/execute the same commands used by the UI. Permissions, revisions, receipt replay and undo must agree across clients.

## Stored contracts

- App documents have stable screen/node/variant/query/action IDs. Unknown components, invalid bindings and cycles are recoverable errors, not silent fallbacks to a different meaning.
- Layouts use named slots. Container components can nest children; leaf components reject unsupported slots.
- Properties are typed. Bindings are explicit structured objects, initially literal state and query aggregate references; no arbitrary expression evaluation or code execution.
- Existing library definitions resolve by stable identity and optional release pin. App-local variants can override defaults or JSX without changing the shared library file.
- Data sources are safe vault-relative native database paths. Query limits and source bounds are enforced in the shared parser used by UI and MCP.
- UI overrides use design tokens and supported variants first. JSX is an advanced presentation option using the supported declarative vocabulary; arbitrary JavaScript is not implied.

## Ordered implementation

### AP1 — composition foundation (merged)

- [x] Version-2 app schema, component catalog and structural/typed validation.
- [x] Variant inheritance, cycle detection, independent instance overrides and explicit reset semantics.
- [x] Structured state/query bindings and bounded native database aggregation.
- [x] Generic React tree renderer, screen navigation and shared design tokens.
- [x] Builder entry with component-tree selection, property editing, local JSX override/reset, source preview and explicit revision-checked publication.
- [x] Shared UI/MCP read, validate and write contracts; existing command receipts handle publish/retry/undo.
- [x] Generic starter composition demonstrating data-driven summaries and records; keep the live v1 Gym application intact.
- [x] Unit, backend/MCP and desktop/360×800 production-browser tests and screenshots. Android CI is a release gate recorded on the PR; physical-device checks remain AP5.

AP1 is a working composition/authoring foundation. It does not claim the complete form/action SDK or an automatic conversion of Gym into generic blocks.

### AP2 — reusable record applications (forms/actions and pagination)

- [x] Generic record list/detail/table/form/record-picker components with native schemas.
- [x] State-bound query filters, sorting, pagination and native calculated values.
- [x] Field validation, dirty-form guards, conflict recovery, scoped durable drafts and transactional create/update/delete with receipt replay and undo.
- [x] Named actions and shared UI/MCP contracts; custom presentation cannot bypass validation or authorization.
- [x] Empty expense tracker template through the same generic contracts.
- [x] Relation-aware form controls with scoped search, native IDs and readable labels.
- [x] Native file fields: scoped selection, explicit upload/download and path-array drafts.
- [x] Rich-field editor support: opt-in Markdown text, reusable React editor, inert saved previews and MCP parity.
- [x] Configurable native row/field slots and layouts: sections, order, aliases/help, spans and responsive columns across forms/lists/tables/details.
- [x] Bounded multi-step action composition: native companion saves in one atomic command, explicit bindings and post-commit UI sequences.

### AP3 — reusable definition authoring

- [x] Promote a variant/instance customization into a separate reusable native definition; version dependencies and schema evolution.
- [x] Visual native component/slot insertion, arrangement and responsive container layout controls with keyboard/touch move buttons.
- [x] Bounded repeated native row component trees, extending AP2 field slots; nested/stateful row controls remain follow-ups.
- [x] Style tokens for pages, components and published output. See the style slice below.
- [x] Publish previews: a read-only desktop and phone frame of a page or app as it will look when published. The preview uses the same renderer and tokens, does not execute actions or write the vault, and is not shareable until the author explicitly creates a snapshot. A share link stores only that frozen snapshot, carries no account token, and can be revoked by deleting it. Dependency inspection lists the app, style and data files the preview reads.
- [x] Multiple apps per vault: more than one app document, each with its own screens, navigation, styles and permission role. Desktop and mobile can switch the active app. One app can embed another app's screen as a read-only region. The legacy `Mindspace.app.json` remains the default app.
- Full JSX runtime only after capability isolation, execution limits, failure recovery and account/vault boundary tests are satisfied.

### AP3 styles — tokens for pages, components and published output

- Vault file `Mindspace.styles.json` is optional. When it is absent, pages and accent-only apps keep their current appearance.
- Tokens are ink, muted, background, surface, line, accent, accentInk and focus, with separate light and dark palettes, a system/light/dark scheme, radius, space and a small/body/large font scale.
- Text pairs require 4.5:1 and focus rings 3:1. Colors are hex only.
- A page override may name one Markdown or native page and stays in the vault style file. At most 40 overrides.
- An app theme opts in with `colorScheme`, `useVault` or a palette. `{accent:"teal"|"blue"|"purple"}` alone stays on the existing light appearance.
- A component may set text and background together, plus an accent that has a readable ink. Arbitrary CSS is rejected.
- Ordinary fields edit the tokens. JSON is an advanced replacement. The same parser serves the app builder, page/settings panels, HTTP prepare and MCP `inspect_style_contract`, `read_vault_styles` and `prepare_vault_styles`.
- Saves use the existing revision-checked command, exact retry and undo. Readers can inspect and prepare but cannot submit. Preparation does not write.

### AP3 previews — published appearance without mutation

- Preview a page or an app inside a desktop frame and a 360×800 phone frame.
- The preview is read-only: no record actions, no publication, no vault writes, and no account credentials in the frame.
- It is local until the author explicitly creates a share snapshot. The snapshot is a frozen copy, unlisted, and revocable by deleting that file.
- Show the files the preview depends on. A missing or low-contrast style is an error, not a silent fallback that writes a repair.

### AP3 apps — several apps in one vault

- A vault can store multiple version-2 app documents. `Mindspace.app.json` remains the default when present.
- Each app has its own screens, navigation, theme and a permission role. Switching apps on desktop and mobile does not copy records between them.
- A screen can embed another app's screen as a read-only region. The embed cannot submit the host's commands or read another account.
- Existing single-app vaults keep working. No production Gym data is rewritten.

### AP4 — compose the real applications

- [x] Rebuild Gym food and target screens from the shared components while preserving its food/goal databases and logs. See the gym slice below.
- Add workout template/session/set records, resumable logging and persisted rest timers.
- Add measurements and progress charts; do not fabricate history or user goals.
- Build a study workspace with notes, linked questions/review records and progress.
- Validate expense, trip and task templates against the same registry. Add a component only for a real unsupported capability, rather than inventing speculative abstractions.

### AP5 — production hardening and integrations

- Indexed large-history queries, subscriptions, offline queues/drafts and cross-device conflict behavior.
- Physical Android keyboard/back/background/timer checks, accessibility, performance and exports/restores.
- Optional nutrition/barcode/map/health integrations after providers and credentials are configured.
- MCP parity audit, schema/version upgrade tests and safe template import/export.

## Acceptance gates

A component can be reused on two screens with independent settings; changing an instance does not change the definition or its siblings. Reset restores inherited settings. Queries and state update all bound nodes consistently. Invalid JSX/bindings/cycles show actionable hints. Publication is explicit and stale writes cannot overwrite newer app source. Existing app versions, notes, canvas and component embeds keep working. The generic renderer contains no gym/expense/travel/task-specific branches.

Two independent experiences must eventually be authored through the same contracts before the platform is considered proven: Gym plus expenses or study. Track delivered evidence below rather than equating a schema with a complete builder.

## Delivery ledger

- Plan saved; repository review found v1 fitness screens are a hardcoded React recipe, while reusable component definitions and command receipts already exist. AP1 will reuse those foundations rather than introduce another custom-code runtime.

- AP1 source implemented: 10 built-ins, app-local variants, existing library IDs/pins, independent overrides, structured queries/state, inspector/source preview and explicit publication. Command client extracted for both Gym and compositions. See `docs/connected-documents/APP-COMPOSITIONS.md` for exact contracts and remaining limits.

- Local evidence: 543 frontend tests, 142 backend tests, production build and diagram converter passed. The full 132-scenario production-browser suite passed after recovery guards; all 14 composition scenarios passed again after final partial-variant validation. Recovery scenarios also passed three consecutive desktop/mobile runs. Android workflow results are recorded in the PR.

- AP1 merged in PR #46 (`0c77ff1`), with all checks including Android APK passing.
- AP2 first slice: 15 reusable built-ins now include schema-driven forms, list/table editing controls, record picker/detail and a select control. Named save/delete actions share UI/MCP validation and command replay/undo. Native calculated values and sorting are queried without writing derived fields. An empty expense template demonstrates independent reuse; the live Gym remains unchanged.
- Record inputs now have account/vault/form-scoped durable drafts, stable create identities, export, stale-revision retention and dirty-navigation guards. Command receipt recovery remains session-scoped; this does not claim a cross-device offline queue.
- AP2 follow-ups remain: pagination/large-history queries, specialized relation/file/rich editors, configurable data-row slots and broader action composition. Next implement pagination with consistent counts/totals, then relation-aware field controls before expanding templates. AP3–AP5 remain planned.

- AP2 local verification: 561 frontend tests, 145 backend tests, the full 146-scenario production-browser suite at desktop/360×800, production build, shared-engine check and diagram converter passed. Browser coverage includes create/edit/delete/undo, formula totals, currency isolation, read-only permissions, stale revisions, durable drafts, schema recovery, lost-response replay and duplicate-create prevention. The 28 composition/record browser scenarios also passed against the final build. Android CI is recorded on the implementation PR.

- PR #47 merged (`de351cc`) after all checks and Android APK CI passed.
- AP2 pagination source implemented: shared zero-based query page state and a reusable pager; full matching counts/calculated totals; filter reset, deterministic sort ties, live-page clamping and off-page selection. A read-only MCP query tool shares the engine with the UI. Existing unpaged compositions remain compatible.
- After pagination: relation-aware forms and specialized file/rich editors, then configurable row slots and broader action composition. AP3–AP5 remain planned. Paging uses bounded file snapshots; indexed/offline large-history behavior is not complete.

- Pagination local verification: 579 frontend tests, 149 backend tests, the full 154-scenario desktop/360×800 production-browser suite, production build, shared-engine synchronization and diagram converter passed. Focused coverage includes complete formula totals, shared page state, empty/clamped pages, filter resets, off-page selection, editing/deletion/undo, dirty-form controls and read-only access. All eight pagination scenarios passed again against the final build. Android CI is recorded on the pagination PR.

- PR #48 merged (`f072759`) after pagination and Android CI passed.
- Relation field slice: native relation selectors with explicit target queries, required/single/multiple selection, bounded search/paging, stable ID drafts and readable collection/detail labels. UI and MCP share options and save validation; no production vault content is changed. Commit preserves the existing source-revision command/replay/undo contract rather than adding foreign-key locks or cascades.
- Next: specialized file/rich editors, configurable row/field layouts, then multi-step action composition. AP3–AP5 remain planned.

- Relation slice local verification: 598 frontend tests, 153 backend tests, all 162 desktop/360×800 production-browser scenarios, production build, shared-engine synchronization and diagram converter passed. Coverage includes scoped options, native IDs, labels, required/single/multiple selection, array drafts, stale targets, MCP/HTTP parity, reader/account permissions, replay and undo. All eight relation scenarios also passed against the final build. Android CI results are recorded on the relation PR.

- PR #49 merged (`8683a6d`) after relation fields and Android CI passed.
- File field slice: bounded folder/type/size selection, explicit content-derived uploads, authenticated web/APK downloads, native path arrays, missing-file recovery and separate upload versus record undo lifecycles. File metadata listings now project metadata at the database query. MCP options/upload use the same field rules and native writer checks.
- Next: rich-field editing, configurable row/field layouts, then multi-step actions. AP3–AP5 remain planned.

- File slice local verification: 621 frontend tests, 159 backend tests, all 170 desktop/360×800 production-browser scenarios, production build/shared-engine check and diagram converter passed. Coverage includes scoped metadata, native path arrays, upload replay/collision, exact text bytes, cancellation guards, drafts/missing files, reader downloads, OAuth/HTTP parity, source-only undo and typed folder moves. All eight file scenarios passed again against the final build. Android CI is recorded on the file-fields PR.


- PR #50 merged (`9091e3e`) after native file fields and Android CI passed.
- Rich field slice: optional native `contentFormat: "markdown"` text metadata; shared React visual/source/preview field; exact source strings and advanced-syntax fallback; inert rich collection/detail rendering. Existing native query/record/MCP commands, permissions, drafts, revision checks and undo remain the storage path.
- Next: configurable data-row/field slots and layouts, followed by broader multi-step action composition. AP3–AP5 remain planned; this does not claim a full visual application builder or full JSX runtime.
- Rich slice local verification: 664 frontend tests, 160 backend tests, the full 178-scenario production-browser suite, and all 10 final rich-field scenarios against the final production build at desktop/360×800 passed. Shared-engine synchronization, production build and diagram converter also passed. Coverage includes exact Markdown/source round trips, required/length validation, inert preview/media suppression, rich collections/details, native replay/undo, scoped draft recovery/stale revisions, reader controls, MCP/HTTP parity and vault-relative links (including filenames with spaces). Android CI is recorded on the rich-fields PR.


- PR #51 merged (`34d13f1`) after 664 frontend tests, 160 backend tests, all 180 desktop/mobile browser scenarios and Android APK CI passed.
- Native record layout slice: shared declarative sections/property slots, full-action form coverage, native value previews, grouped table headers and responsive columns/spans. Layouts inherit through variants with independent per-instance overrides and explicit inspector publication/reset. MCP discovers limits and uses the same read/prepare/command contracts. Existing layouts and native data remain supported.
- Next AP2 item: broader multi-step action composition. AP3–AP5 remain planned; drag/drop and arbitrary repeated row component trees are not part of the native field-slot slice.
- Layout slice local verification: 691 frontend tests, 164 backend tests, all 10 focused desktop/360×800 layout scenarios, production build/shared-engine check and diagram converter passed. Coverage includes strict metadata/source validation, inheritance and independent reset, required/native action coverage, grouped headers/calculated values/rich previews, relation/file controls, source-only publication/replay/undo, scoped draft recovery/stale data and MCP/HTTP/reader/account parity. Full production-browser and Android CI results are recorded on the layout PR.


- PR #52 merged (`f409836`) after native record layouts, 691 frontend tests, 164 backend tests, all 190 browser scenarios and Android APK CI passed.
- AP2 action sequence slice: bounded named UI sequences; primary save plus companion native records with stable namespaces and input/state/record/literal bindings; staged validation and one coalesced multi-file command; confirmed-commit UI effects, replay and whole-command undo. The shared MCP/HTTP planner exposes the same rules and permissions. No production app or history is rewritten.
- AP2's bounded record-application foundation is implemented. Next is AP3 reusable definition authoring: promote reusable variants/instance customizations, then visual component/slot controls. Advanced scripting, external/persistent workflow scheduling, cascade policies and physical/offline hardening remain later work.
- Sequence local verification: 715 frontend tests, 169 backend tests, all 10 focused desktop/360×800 sequence scenarios, production build/shared-engine check and diagram converter passed. Coverage includes graph/mapping validation, stable namespaced IDs, native parent relations, same-file staging, later-step failure, stale-file atomic rollback, update/upsert, receipt replay after reload, whole-command undo, cancel/post-success behavior and MCP/HTTP/reader/account parity. Full browser and Android CI results are recorded on the sequence PR.

## Progress — AP3 native definition authoring

- PR #53 merged. Native `.app-component.json` definitions now support stable identity, static instance promotion, reuse with independent overrides, optional release pins, versioned publication with five retained releases and dependency inspection.
- Promotion retains live bindings/child slots/native controls. Definition/app updates use the existing atomic command, retry and undo contracts; used publications guard the root revision. Dirty forms retain their current controls and inputs when shared definitions change.
- The desktop/mobile builder provides promotion, definition JSON editing, preset selection and release pins. Three read/prepare-only MCP tools share HTTP/engine validation and writer/account command boundaries. See [usage and format](../APP-COMPONENT-DEFINITIONS.md).
- **Next slice:** visual native component insertion and arrangement, with catalog/slot restrictions, stable IDs, keyboard reorder/remove, responsive column controls, and existing Apply/Publish/undo/MCP parity. Then arbitrary repeated row trees and style-token authoring; multi-launcher embedding follows. Full executable JSX requires isolation first.
- This completes the first AP3 bullet for native components. AP3 visual authoring and AP4–AP5 remain; no production Gym rewrite is claimed by this slice.

## Progress — AP3 visual native structure authoring

- PR #54 merged (`14831c5`) after 737 frontend tests, 176 backend tests, all 210 production-browser scenarios and Android APK workflow 139 passed.
- Native structure authoring adds a keyboard/touch outline, typed catalog/variant/preset insertion, supported destination slots, sibling/cross-screen moves, confirmed subtree removal and responsive grid/stack controls. Stable identities, native data actions, inherited defaults and local overrides remain intact. Structural changes preview locally and publish through existing revision/receipt/undo contracts.
- `prepare_app_structure` and its HTTP preparation endpoint use the same pure editor as the UI. No rendering or preparation executes actions or writes records. Root/cycle/identity/slot/reference/binding guards and account/writer boundaries remain enforced. See [usage and payloads](../connected-documents/APP-STRUCTURE.md).
- **Next:** bounded arbitrary repeated row component trees, extending AP2's trusted field layouts. Define row-scoped read bindings, permitted native components/slots, stable identity, paging, validation and draft/action boundaries before adding the visual row editor. Then style-token authoring and publish/dependency previews, followed by multiple launchers/embedded compositions. AP4 real applications and AP5 hardening remain planned.
- This completes native component-tree/container authoring; record field-section JSON editing remains available. Drag/drop, arbitrary row children, full executable JSX and durable cross-reload designer drafts are not claimed here.

## Progress — AP3 bounded repeated row components

- PR #56 squash-merged as `c858eac`. Workflow [46346146493](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46346146493) passed checks and the APK job. Merged #55 (`6bd6634`) is visual structure authoring and does not include row templates.
- `ui.records` row slots compose native presentation components per current query row, with read-only scalar bindings and native `ui.record-value` rendering for rich/file/relation/calculated fields. Counts/totals, paging and native edit/delete/forms retain existing providers, permissions and transaction guards.
- The designer creates/arranges row trees, selects native fields and applies row bindings; empty lists have a labelled designer-only template preview. Native preset promotion/reuse/pins preserve contextual row bindings without data snapshots. Existing structure/catalog/prepare/command MCP contracts expose the same feature, including `kind:bind-row` and contextual field dependencies.
- Bounds: 40 template nodes, query page limit 50, app-wide 2000 expanded native component instances, plus existing source/depth limits. Stateful/nested row controls, non-presentation row targets, bad fields, incompatible presets and scope escapes are rejected. See [guide](../connected-documents/APP-ROWS.md).
- Evidence for product head `e073304`: checks job on workflow run [46339688683](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46339688683) passed 787 frontend tests, 187 backend tests and all 234 production-browser scenarios. Gradle reported `BUILD SUCCESSFUL`. The APK job was red only because `actions/upload-artifact` hit the account storage quota (138 retained APK artifacts; this integration cannot delete them; GitHub recalculates usage every 6–12 hours). The workflow now requires the assembled APK and its digest, keeps artifact upload best-effort, and retains new artifacts for 5 days.
- **Next after this merge:** style tokens, then publish previews, then multiple apps. Full executable JSX remains gated on isolation. AP4 real apps and AP5 hardening remain planned.

## Progress — AP3 style tokens

- PR #57 squash-merged as `be2a26f`. Main workflow [46349335482](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46349335482) passed checks and the APK job.
- Optional `Mindspace.styles.json`, opt-in app themes, component colors, and page overrides. Missing files and accent-only apps keep the current appearance. Contrast floors are 4.5:1 for text and 3:1 for focus. MCP adds `inspect_style_contract`, `read_vault_styles`, and `prepare_vault_styles` (123 tools). See [APP-STYLES.md](../connected-documents/APP-STYLES.md).
- Local verification: 792 frontend tests, 188 backend tests, and the new desktop/360×800 style scenarios. Screenshots: `docs/screenshots/app-styles-{builder,published}-{desktop,mobile}.png`.

## Progress — AP3 publication previews

- PR #58 squash-merged as `362c3c9`. Main workflow [46351416867](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46351416867) passed checks and the APK job.
- A publication preview renders desktop and 360×800 frames for an app or a page. It does not execute actions or write. A share snapshot is created only by an explicit action and is revoked by undo or by deleting `Previews/{id}.preview.json`.
- MCP adds `preview_publication` and `prepare_preview_snapshot` (125 tools). Preparation does not write, and `share` must be true. See [APP-PREVIEWS.md](../connected-documents/APP-PREVIEWS.md). Local verification: 794 frontend tests, 189 backend tests, and the desktop/360×800 preview scenarios. Screenshots: `docs/screenshots/app-preview-{desktop,mobile}.png`.

## Progress — multiple apps

- PR #59 squash-merged as `fa951c2`. Main workflow [46353149605](https://github.com/JayeshBhangale2001/trip-planner/actions/runs/46353149605) passed checks and the APK job.
- A vault without `Mindspace.apps.json` still opens `Mindspace.app.json`. Additional apps live in their own `.app.json` files. Switching changes only the registry's active id and does not copy pages, records, or styles.
- An app marked `access: "write"` can be opened only by someone who can edit the vault. `ui.app-embed` shows another app's title and screens and cannot embed the current app or run its actions.
- MCP adds `list_vault_apps`, `prepare_app_switch`, and `prepare_additional_app` (128 tools). Desktop and phone use the same switcher. Screenshots: `docs/screenshots/app-switch-{desktop,mobile}.png`.

## Progress — AP4 Gym food and targets

- A Gym composition uses the shared renderer for Today, Diary, and Targets. It reads the same `Fitness/Food diary.database.json` and `Fitness/Nutrition goals.database.json` schemas as the v1 recipe. Existing rows are not rewritten, and `Mindspace.app.json` is not replaced.
- A query can compare with `eq`, `lte`, or `gte`, keep a sorted window of 1–100 rows, and scale a sum by another numeric property. Totals multiply per-serving values by servings. The target is the latest goal on or before the diary date. No target is invented.
- `prepare_gym_app_install` plans the create-only command. The MCP catalog is 129 tools. App tools accept an optional `.app.json` path and otherwise use the active app. See [APP-GYM.md](../connected-documents/APP-GYM.md). Screenshots: `docs/screenshots/app-gym-{desktop,mobile}.png`.
- **Next:** workout templates, sessions, sets, and a persisted rest timer. Then measurements and charts, a study workspace, and trip/task templates. AP5 hardening stays after those slices. Full executable JSX stays gated.

## Progress — Explore World app

- An installable Explore World composition uses the shared renderer, a place-title preset, repeated place rows, place and trip databases, a wishlist filter, an OpenStreetMap map, and a Google Maps link. It does not edit notes such as `Places/Leh.md`.
- `prepare_explore_app_install` plans the create-only command. The MCP catalog is 130 tools. The app registers in the vault app list and keeps another active app in place. Its theme inherits vault light and dark tokens. Publication preview stays read-only. See [APP-EXPLORE.md](../connected-documents/APP-EXPLORE.md). Screenshots: `docs/screenshots/app-explore-{desktop,mobile}.png`.
- Remaining AP4 workout, measurement, study, and template slices, and AP5 hardening, are not part of this app.
