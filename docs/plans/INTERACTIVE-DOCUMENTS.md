# Mindspace: connected documents and component-based pages

Implementation status is maintained in [IMPLEMENTATION-MASTER.md](IMPLEMENTATION-MASTER.md). The design below is background; do not maintain a second backlog here.

Status: implementation tracking, 21 November 2026. PR #26 now includes the compatible connected-document release described in [the implementation guide](../connected-documents/README.md). This roadmap also contains later architecture milestones; those are not all delivered by this PR. Collaboration is excluded. Existing vaults, per-user authentication, OAuth/MCP and the .NET 10 backend remain supported.

## Product outcome

A page should feel like a Notion document while behaving like a small application: write normally, insert a live database, display a calculation, press a button, and have the related map or summary update. Advanced authors can add HTML or JSX components without giving up normal page editing.

For Explore World, the intended result is concrete: a native India map bound to the Places database; a selected-place card; a trip builder; editable day-by-day plans; live totals; and a Shortlist button. Changing a place updates the map and summaries without regenerating a large standalone HTML snapshot. The gym vault supplies a second realistic example: a workout session with exercise relations, calculated training volume, a Log set button, and an updating progress chart.

## Decisions

| Area | Decision |
|---|---|
| Default experience | Read first. Notes expose Read / Visual / Source; other editable documents expose Read / Edit. Newly created files open ready to author. |
| Everyday authoring | React-based block editing with typing, selection, `/` insertion, block handles, drag/drop, keyboard shortcuts and touch sheets. JSX is optional developer functionality. |
| Canonical new document | Versioned structured JSON with stable page/block IDs, typed properties and references. It is data rendered by React, not an executable source file. |
| React adoption | Introduce the React document surface inside the Angular shell first; migrate navigation/shell after parity. Keep Tiptap/ProseMirror’s editing foundation rather than implementing text selection from scratch. |
| Compatibility | Existing Markdown, database JSON, JSON Canvas, Excalidraw, HTML and attachments keep their own authoritative formats. Do not silently convert or double-write every legacy page. |
| Table engine | Prototype AG Grid Community behind an adapter for database views. Maintain a separate compact renderer for ordinary document tables. Enterprise features require a documented licence decision. |
| Calculations | Build on the current shared formula engine. Add reactive document context and an optional isolated JavaScript calculator later. Calculations never write data. |
| Mutations | Buttons, controls and components use one typed command service shared with first-party UI and MCP. |
| Custom code | Trusted built-in blocks render directly in React. User HTML/JSX runs in an isolated component frame with a narrow SDK. Arbitrary scripts do not execute in the application’s authenticated JavaScript environment. |
| Delivery | Small reviewable PRs with desktop/mobile evidence and Android CI, using copied real-world vault fixtures. No paid service or grid licence is purchased by this plan. |

## 1. A coherent shell and writing experience

- One visible left-sidebar toggle in the top bar, reachable in expanded and collapsed states. Add an accessible keyboard shortcut, a collapsed navigation rail on desktop, and a drawer on mobile.
- Persist sidebar visibility and width per device; clamp widths after window resize/rotation. Keep the right properties panel independent. Opening a page should not unexpectedly undo a deliberate sidebar collapse.
- Support keyboard resizing and generous pointer/touch handles. Preserve focus when a panel closes; expose `aria-expanded` and labels.
- Read is the default when opening an existing file. Changing modes flushes pending edits and remains in the editor if saving fails.
- In the future connected-document model, explicit buttons/forms can operate in the reading layout when authorized, while structural editing remains hidden. Reading a document must never trigger an automatic write or deletion.
- The block menu includes text, headings, lists, tasks, toggles, callouts, columns, images, media, links, database views, formulas, controls, buttons, charts, maps, HTML and custom components. Native Android Back closes menus and sheets before navigation.

### Initial layout specification

Use shared sizing tokens rather than separate, drifting desktop and APK styles:

| Element | Initial design |
|---|---|
| Desktop left panel | 264 px default, 220–400 px resizing bounds; 56 px collapsed rail. |
| Toggle | Permanently visible in the top bar, 44×44 px hit area, labelled state, stable focus and shortcut. |
| Mobile / Capacitor | Drawer width `min(320px, 100vw - 48px)`; the existing <768 px breakpoint and native-device detection remain authoritative. |
| Splitter | 8 px desktop hit area, pointer cursor and keyboard arrow resizing; no invisible one-pixel-only target. |
| Record details | Approximately 420 px desktop side panel; a full-width mobile sheet with a reachable close button and independently scrolling content. |
| Table density | Compact/comfortable/tall presets; interactive mobile controls retain at least a 44 px target. |
| Grid columns | Title starts near 260 px, ordinary columns near 180 px; initial 100–600 px resize bounds, overridable by type. |

These are prototype defaults, to be tested against the real Explore World and gym content. Wrapping and row auto-height must still expose full text; a manually shortened row needs a clear expand/open-detail affordance. Neither sidebar auto-collapse nor a grid auto-fit operation should overwrite an explicit saved preference unexpectedly.

## 2. Tables that handle real content

Treat **document tables** and **database views** as related experiences, not interchangeable storage formats.

The current visual editor already has basic table resize handles. The upgrade must make layouts durable across reopening and bring comparable controls to database views. Both need column dragging/resizing, width limits, content auto-fit, wrapped headers/cells, multiline editing, automatic row height and optional manual row height. Add visible overflow handling instead of clipped text. A row’s height accommodates its tallest wrapped cell; resetting its manual height restores automatic sizing.

Database features are grouped into explicit deliverables:

| Group | Features |
|---|---|
| Layout | Resize/reorder/hide/pin columns, row density, wrapping, manual/automatic heights, sticky headers, saved view layouts. |
| Editing | Typed editors, validation, keyboard cell navigation, undo/redo, duplicate/delete, bulk actions and error feedback. |
| Discovery | Search, compound filters, multi-column sort, grouping, summaries, pagination/virtualization, related-record navigation. |
| Rules and presentation | Conditional cell/row formatting, type and formula validation, required fields, reusable record templates and readable validation errors. |
| Exchange | Copy/paste, CSV import/export with validation, and clear capability/licence decisions for advanced clipboard/Excel features. |
| Rich cells | Attachments, links, formulas, buttons, controls, rich document/canvas columns and custom component previews. |
| Advanced grid | Assess pivoting, advanced aggregation, server-side row models, integrated charts and advanced selection against the Enterprise feature/licence matrix. |

Do not promise every AG Grid API as an immediately available product feature. Maintain a tested feature matrix distinguishing available, planned, custom and licensed functionality.

Persist layout against stable column IDs and view IDs. Row-height overrides use stable row IDs. Personal reading-time adjustments can remain local; changing a shared saved view requires editing permission. For Markdown tables, keep presentation metadata outside visible Markdown cell text and preserve portable exports.

Performance matters: automatic height and rich cell renderers cost memory and can reduce virtualization. Mount only visible interactive components, use lightweight cell previews and open complex row documents in a detail panel. Benchmark a representative 10,000-row fixture before accepting the grid adapter.

## 3. Reactive formulas, inline values and controls

The existing formula columns, relations, rollups and inline fields are a starting point, not missing features to rebuild.

Add a common expression context for page properties, the current row, a parent row, named controls and referenced tables. Offer the same formula builder in a column, an inline value, a button condition or a view filter. Include completion, type information, readable errors and a dependency inspector.

Store references by stable IDs even when the author sees names. Recompute affected dependencies rather than the whole vault. Detect cycles, deleted references and invalid types without breaking page rendering. Specify how clock-based formulas refresh.

Support two deliberate calculation modes:

1. **Formula mode:** the existing bounded expression language, extended with document/table references and aggregates.
2. **JavaScript mode:** an optional pure function over declared inputs, running in an isolated worker/interpreter with time/memory limits. No network, storage, DOM or write APIs. Declare dependencies for reliable recomputation; define deterministic clock/random behaviour.

Keep the same result/error contract in the web app, backend and MCP. Choose the JavaScript runtime after a prototype verifies isolation and calculation parity; do not use direct `eval()` or treat a general-purpose Node VM as a security boundary.

Controls include select, multi-select, checkbox, date/range, number/slider, text/search and record selectors. A control can filter several views or feed formulas. Its persistence is explicit: temporary view state, a page property or a row property.

## 4. Buttons and actions

Support inline buttons, page-level buttons and database button columns. Configuration includes label/icon/style, visibility, disabled condition, input bindings and action sequence.

Add page forms and a database form view: bound inputs, required fields, validation, conditional visibility and a submit action. Forms operate through the same action service, not arbitrary HTML form submission.

First actions: create/duplicate a page or row; update properties; append or insert blocks; navigate; set/reset controls; create a reminder; and move a permitted page or row to trash. Add reusable templates for Log workout, Add trip day and Shortlist place.

Use server-validated command batches with revision checks, idempotency keys, results and audit entries. A failed batch must not silently leave half of a trip plan. Offer undo where possible and confirmation plus trash/recovery for destructive actions. A formula can decide whether a button is enabled; it cannot perform mutations while rendering.

Automations come after manual actions work: schedules or explicit record changes trigger those same actions. Persist jobs and retries; define missed-run handling. External integrations/Packs-style connectors are a later adapter layer with per-user credentials kept on the server; do not put service credentials in JSX or HTML. Do not add an always-on paid hosting service without a separate decision.

## 5. Native HTML and React components

Add `/html` and `/component` blocks to pages and rich database cells. They can visually inherit typography, spacing, colours and responsive sizing while binding to the surrounding document.

A component definition has an ID, version, prop schema, declared capabilities, source/compiled bundle and fallback. An instance stores bindings and local state. A row instance receives its row/parent context; a page instance receives its page context. Package dependencies are bundled and allowlisted; arbitrary runtime imports are not enabled.

The SDK should expose operations such as reading bound page properties, querying an authorized table, subscribing to changes and requesting a typed action. It should not expose raw SQL, authentication tokens or a blanket “delete anything in the vault” function.

For custom code, isolate execution and validate the source window, instance identity, message schema and permissions at the host boundary. Revalidate every command on the server. Make network access separately declared. Scope writes to approved pages/tables; a component cannot grant itself access to other vaults. Deletions use the same trash/confirmation rules as normal UI actions.

Start with a restricted JSX/component API and worker-isolated custom computation. A sandbox frame alone is not proof that runaway rendering cannot freeze a client; demonstrate failure containment before expanding to unrestricted React packages. Provide error boundaries, execution budgets, a last-working version and a way to disable a broken component without losing document content. Ship built-in component assets with the APK. Store photographs as referenced attachments instead of embedding base64 repeatedly into document source; the current atlas already demonstrated the cost of a large HTML file.

A wholly JSX-authored page can be an advanced page component. Normal documents remain visually editable without editing JSX, and their formulas, links, blocks and data stay queryable.

### Proposed authoring example

This is an SDK sketch, not an API that exists today. The row is an authorized binding; `shortlist-place` is a declared server-validated action, not direct database access.

```jsx
export default function PlaceCard({ row, actions }) {
  return <Card>
    <Heading>{row.Name}</Heading>
    <Image asset={row.Photo} />
    <Button onClick={() => actions.run("shortlist-place", { rowId: row.id })}>
      Add to my trip
    </Button>
  </Card>;
}
```

The same instance can appear on a normal page, in a rich database cell, or in a trip dashboard. Its property bindings and action permissions are part of the saved component instance.

## 6. Document/storage contract and compatibility

Use a versioned native document, for example `*.mindpage.json`, with stable page ID, properties, block IDs/types/versions, child order and bindings. Extend database schemas additively for rich-content, button and component cells.

Use one document service and one command service behind React UI, legacy adapters, components and MCP. Preserve the existing revision/conflict model. Add a rebuildable SQLite query index for rich documents and database rows when file scans stop being adequate; do not create a second competing source of truth. Track the source revision represented by the index.

Retain Markdown and current database/canvas files as working formats. Promotion to a native block page is explicit, backed up and reversible, preserving links and attachment references. Export a portable Markdown/HTML representation with a report for interactive features that cannot round-trip. Keep raw components and manifests available in full vault exports.

The new document and row-column references need stable file/document IDs as well as stable row/column IDs so folder moves and display-name changes do not break formulas or actions. Migrate old path-based references through an adapter, rather than replacing them blindly.

## 7. MCP parity

Ship MCP parity in the same phase as each UI feature, not at the end of the roadmap. Expose schemas and capability discovery; page/block CRUD; database row/property/view/layout operations; formula definitions/evaluation; controls; button definitions and explicit action execution; and component definitions/instances and their bindings. Tool names are to be finalized against the current catalog.

Use the same permissions, expected revisions, validation, limits, trash semantics and action service as the UI. Keep “define a button” separate from “execute it”. Test model-visible schemas and real MCP discovery, not only server registration.

## Delivery sequence and acceptance gates

| Phase | Deliverable | Gate before proceeding |
|---|---|---|
| 0 | Current link repairs, default reading, safe mode changes and a precise sidebar design | Real alias-table regression, no accidental writes, saved drafts retained after failures, desktop and 360×800. |
| 1 | Table layout model and grid adapter prototype | Width/wrap/height survive reopen; links work inside cells; keyboard and touch editing; a recorded Community/Enterprise matrix and performance baseline. |
| 2 | React block-document surface and versioned schema | Existing pages remain usable; editing/undo/IME/linking work; a tested import/export and recovery path. |
| 3 | Reactive formulas and controls | Dependent values update consistently across page, table and MCP; cycles and missing references have stable errors. |
| 4 | Inline/table buttons, forms and transactional actions | Log set and Shortlist place work, retries do not duplicate data, failed actions retain consistency, delete/undo behave correctly. |
| 5 | Rich database cells, HTML blocks and component SDK | Components react to bound properties and request permitted actions; unauthorized reads/writes and runaway code are rejected. |
| 6 | JSX component authoring and reusable registry | A custom India map and gym session widget are versioned, recoverable and work in web and APK. |
| 7 | Shell migration to React, scaled querying and optional automations | Navigation/auth/OAuth/MCP parity; measured large-dataset behaviour; offline behaviour documented and tested; no legacy content stranded. |

Each phase should be split into small PRs. Do not combine a frontend rewrite, a storage migration and all runtime permissions into one release. Time estimates follow the grid/runtime prototypes and a written acceptance checklist; “everything in Coda/AG Grid” is not a finite or honest single-PR estimate.

## Evidence and references

- Current code reviewed: Angular workspace/mobile shell, Tiptap page editor, database schema/evaluator, inline fields, HTML sandbox, Excalidraw integration, MCP services and EF Core `AppDbContext`.
- [Coda formula basics](https://help.coda.io/hc/en-us/articles/39555858394637-Basics-of-Coda-formulas): one formula experience used across document elements.
- [Coda canvas columns](https://help.coda.io/hc/en-us/articles/39555806187917-Canvas-column-type): rich content inside rows.
- [Coda buttons](https://help.coda.io/hc/en-us/articles/39555758072717-Button-basics) and [controls](https://help.coda.io/hc/en-us/articles/39555865536013-Canvas-control-basics).
- [Coda connected views](https://help.coda.io/hc/en-us/articles/39555897467021-Create-connected-table-views).
- [AG Grid sizing](https://www.ag-grid.com/angular-data-grid/column-sizing/), [row height/wrapping](https://www.ag-grid.com/angular-data-grid/row-height/) and [Community/Enterprise comparison](https://www.ag-grid.com/react-data-grid/community-vs-enterprise/).

This roadmap adopts useful interaction patterns while giving Mindspace its own coherent implementation. Collaboration and enterprise purchasing are outside the requested scope.


## Implementation tracking for PR #26

| Area | Working implementation | Remaining roadmap work |
|---|---|---|
| Read and navigation | Table alias repairs, Read defaults, visible modes, safe flush failures, stable sidebar toggle/rail/width persistence and mobile drawer sizing | Continued interaction polish as fixtures grow. |
| Tables | Database layout persistence, widths/wrap/heights/pinning/order/density, AG Grid Community adapter with 10k-row fixture, eight views including form, portable Markdown-table layout metadata | Enterprise features are unlicensed; native grid header filters are transient, while shared view rules remain authoritative. |
| React documents | Versioned native files, Tiptap rich text, slash insertion, block handles/order, properties, undo/redo, recovery, Markdown snapshot/full-JSON export | Explicit rich Markdown import/promotion and a universal stable-file-ID migration remain separate. |
| Calculations | Shared reactive page, parent-row and bound-table formula context, named dependencies/errors, explicit controls | General JS calculations and a dependency-inspection UI are not shipped. |
| Actions/forms | Native/HTML/component/database buttons, document/database forms, single-file atomic batches, revisions, bounded retry keys, recoverable trash | Cross-file transactions, general automation scheduling and third-party Packs remain separate. |
| Rich cells/components | Native page columns, declarative HTML bindings, bounded JSX rendered by React, version history/pinning/disable, scoped declared actions | Unrestricted React packages and arbitrary script execution are not enabled. |
| Demonstrations | Synthetic native India map/trip-budget builder and gym logger/chart in the Welcome vault, validated through the backend engine | No automatic rewrite of the owner's live vaults. |
| Shell/index | Angular shell retained with React document islands; .NET SQLite source storage unchanged | Full shell migration and a rebuildable query index require separate parity/performance gates. |

This is an incremental implementation of the requested product direction, not a claim of full Coda/Notion/AG Grid parity. See the implementation guide and grid capability matrix for the exact supported contract.
