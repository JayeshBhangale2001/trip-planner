# Composable apps — composition and record actions

The ordered product plan is `docs/plans/APPLICATION-PLATFORM.md`. This release starts that plan with a generic, stored composition and an inspector, not a complete drag/drop application builder.

## Create safely

Use **Create composable app** in the desktop toolbar/command palette or the mobile New sheet. Install into a server vault without an existing `Mindspace.app.json` or `App/Records.database.json`. One create-only command installs a Personal hub and an empty native records database. Occupied paths reject the transaction. The existing Gym v1 recipe is not automatically converted or overwritten.

A version-2 root app opens in the generic renderer. **App builder** opens the inspector; **Preview app** returns to runtime interaction; **Open vault** exposes ordinary pages/databases/canvas. Explicit file deep links still open the vault editor. Screen and design mode are URL query parameters (`screen`, `design=1`); Back/Forward works through the normal router. State values are transient in this slice.

The current entrypoint is one root app per vault, with up to 12 screens. Multiple app launchers/embedded compositions are future work, not implied by the renderer.

## Reusable component contracts

| Component | Main properties | Slots |
| --- | --- | --- |
| `ui.stack` | `gap` (0–64) | `content` |
| `ui.grid` | `columns` (1–4; collapses on mobile) | `content` |
| `ui.card` | — | `content` |
| `ui.heading` | `text`, `level` (1–3) | — |
| `ui.text` | `text` | — |
| `ui.metric` | `label`, scalar `value`, `unit` | — |
| `ui.button` | `label`, named `action` | — |
| `ui.input` | `label`, declared text `state` | — |
| `ui.records` | `query`, optional `titleProperty`, `empty`, `editForm`, `deleteAction` | — |
| `ui.select` | `label`, text `state`, comma-separated `options` | — |
| `ui.record-form` | named save-record `action`, `label` | — |
| `ui.record-table` | `query`, comma-separated property-ID `fields`, `editForm`, `deleteAction`, `empty` | — |
| `ui.pagination` | `query`, `label` | — |
| `ui.record-picker` | `query`, text `state`, `label` | — |
| `ui.record-detail` | `query`, text `state` | — |
| `ui.divider` | — | — |
| `library:<stable-id>` | Existing `.component.json` property schema | — |

Nodes have stable IDs. Variants declare a `base`, property defaults, optional declarative `presentation` and optional library `release` pin. Variants can inherit other variants; cycles and chains beyond eight are rejected.

Resolve in this order: platform/library defaults → base-to-derived variant properties → instance properties → explicit instance bindings. The most specific presentation/release override wins. Library release pins select the property schema and source together; a missing pin is an error rather than an upgrade. Library disable/duplicate-identity rules still apply. Resolution caches the library registry within one render/validation; it does not share account/vault state globally.

Example instance:

```json
{
  "id": "record-count",
  "component": "summary-card",
  "props": {"label": "My records"},
  "bindings": {"value": {"query": "all", "field": "count"}},
  "presentation": "<Card><Heading><Value property=\"label\"/></Heading><Value property=\"value\"/></Card>"
}
```

This changes only that instance. Editing the app-local variant changes its instances in the app; it does not publish a new external library definition. Promoting app variants into separate reusable definitions is AP3.

## Builder workflow

Select an instance in the preview or instance picker. Edit its properties/bindings JSON and optional local JSX, then **Apply instance overrides**. Raw field edits must be applied before publication; Publish is disabled while unapplied text remains. **Reset properties and JSX** removes those local overrides while retaining explicit bindings. The source/variants editor can insert, nest, reorder or remove nodes through the same stored schema, with **Validate and preview source** before publication. Visual insertion and arrangement are later work.

**Publish app** validates on the server, checks the source revision, and submits the exact prepared operation through the shared app command service. Preview/validation never run record writes. Runtime named actions include navigation, typed state assignment and explicit record-form/row actions. Data actions run only through trusted form/row controls; arbitrary JSX buttons cannot bypass form validation. Builder preview disables those actions and inputs so selecting a control does not execute it.

A stale publication preserves the local draft and rejects the write. **Discard draft** adopts current server source. Pending publication exposes retry with the exact frozen key/payload; it uses the existing receipt replay and undo service. Gym and compositions now share that command client. Undo is revision checked and cannot overwrite newer edits. Unpublished inspector drafts remain in memory while mounted, with a browser unload warning; process-durable drafts are not claimed. Reload recovery applies to attempted commands through existing session storage, not unapplied editor fields.

Malformed version-2 compositions offer source recovery and the vault route. Generic `read_file`/`write_file` remain available for malformed JSON that cannot be classified as version 2. Writes through these generic file tools are still untrusted input to the runtime parser.

## Queries and state

Queries reference safe native database paths. Filters are strict equality on native evaluated values and can reference a literal or declared state. `skipWhenEmpty: true` explicitly makes a text-state filter optional while blank. The starter uses that contract for category filtering.

Results supply total `count`, optional native-number `sum`, and bounded rows. Metrics bind to `{query, field:"count"|"sum"}`; properties can also bind to `{state}`. Record lists use the same query results, including native property names. Totals include all matching rows; the displayed list is capped by the query limit. Native formulas/rollups are evaluated without materializing values; relation dependencies must be explicitly declared by app query paths. Up to three `{property,direction:"asc"|"desc"}` sorts apply before the displayed limit. Formula errors in filters, sorts or sums are shown as query errors. Queries may declare a numeric zero-based `pageState` and reuse `ui.pagination` controls; see Pagination below.

Bounds: 500,000 app source characters, 300 nodes, nesting 16, 12 screens, 100 entries per configuration dictionary (50 properties/state), 10 filters/query, 1–100 displayed rows/query, 10,000 source records/database, 2 MB source/database and 4 MB combined query sources. Backend dependency loading also caps combined data/library bytes at 4 MB and definitions at 100. Sums are finite and bounded. Invalid references/types/slots/JSX show hints, not silent reinterpretation.

Typed vault moves rewrite query database paths (and v1 diary data paths); titles, literals and JSX strings are preserved. Library references use stable identities. Raw paths embedded in custom JSX are not automatically rewritten.

## MCP and publication

Catalog contains 115 tools after the file-field slice.

- `get_app_component_catalog`: discover typed built-ins, defaults and slots.
- `get_app_composition_starter`: `template="hub"` (default) or `template="expenses"`; get app/database files without writing; install using create-only command operations.
- `prepare_app_record_action`: validate a declared data action and prepare a native database operation without writing; use current app/data revisions, then submit via `submit_vault_command`.
- `get_app_file_options`: search/page the metadata of eligible vault files without loading their contents.
- `upload_app_file`: explicitly upload one file under the field policy; return a native path to attach in a separate record command.
- `get_app_relation_options`: search/page a declared relation field's eligible native target records without writing.
- `query_app_records`: read a declared app query with transient typed state overrides and optional selected-record projection; returns matching count/sum, page metadata and captured app/data revisions.
- `read_app_composition`: read validated source and current revision from the approved vault.
- `prepare_app_composition`: validate new source and prepare one update operation without writing. Submit through `submit_vault_command`; retry the same payload/key; undo through `undo_vault_command`.

The UI prepare endpoint and MCP use the same service and bundled pure validator. Account/vault permissions are enforced on reads and commands. Refresh connector tool discovery after deployment to expose new tool names.

## Explicit follow-ups

Remaining AP2 work includes rich editors, data-component slots and broader action composition. AP3 adds visual composition, promotion/version evolution, multiple app launchers and advanced component authoring. AP4 composes Gym/study/expenses from those capabilities. Arbitrary JavaScript/hooks/imports remain behind a later isolated runtime; AP1 JSX uses the existing declarative tags and bounded formula expressions. No production vault content is seeded or converted by this PR.

## Typed forms and record actions (AP2 first slice)

**Create expense tracker** is available in the desktop toolbar/command palette and mobile New sheet. It installs `Mindspace.app.json` and an empty `Apps/Expenses/Transactions.database.json` atomically with create-only operations. Existing paths reject installation. No production vault is seeded or converted. Overview, Transactions and Details use the same generic registry, not a domain branch in the renderer. Amount plus optional fee is a native formula; totals are isolated by selected currency, with no implicit exchange conversion.

A save action declares its query and editable native property IDs:

```json
{"kind":"save-record","query":"transactions","fields":[
  {"property":"name","required":true},
  {"property":"amount","required":true,"min":0}
]}
```

A delete action is `{"kind":"delete-record","query":"transactions"}`. Lists/tables name an `editForm` node using a save action on the same query and/or a `deleteAction` on that query. Edit opens that form, including navigation to its screen. Deletion requires confirmation. One form can be dirty at a time; screen/state/builder/vault controls guard unsaved inputs. Columns display native names and calculated values; the table scrolls horizontally within its card on narrow screens. This table is a lightweight app surface, not a replacement for the full database grid.

Editable types: title, text, finite number, checkbox, ISO date, select, status, configured native relations and native files. All declared values are supplied explicitly; required values, number bounds and schema options are validated on both UI and server. Computed and rich fields still use their specialized native editors. Other row values/metadata, linked page paths and database schema/views are preserved. Existing and resulting records must match the named action query. Query scope is an application validation contract, not a new row-level authorization policy.

`prepare_app_record_action` receives `change_json` with `{action,id,mode:"create"|"update"|"delete",values:{propertyId:value},state:{stateId:value}}`, plus `app_revision`, `data_revision` and optional approved `vault`. The UI uses the same validator through `POST /api/apps/records/prepare`. Preparation checks the root app revision, schema, values and query scope, returning one update operation. Commit atomically checks the target database revision through the shared command service. It does not lock the app configuration or other query dependencies across preparation and commit. Read-only callers may prepare but cannot submit. Receipt replay and revision-checked undo use the existing command tools.

Dirty record inputs persist in browser/device local storage scoped by hashed server/account/vault identity, form/action/data path and edited record ID. Drafts retain captured app/data revisions; remote edits preserve inputs and require cancel/reopen before saving. **Download form draft** exports inputs for recovery. Schema-incompatible drafts remain downloadable until explicit cancel. Changing account/vault never adopts another scope's inputs. Editing drafts are restored when that record is reopened; app navigation/state and inspector source drafts are not persisted by this mechanism.

Before submission, a stable record identity and attempted marker are persisted. Pending command payloads/receipts still recover from session storage using the exact key and operation; **Retry save** never prepares a fresh write. If a browser process loses that receipt but the stable created identity already exists, another create is blocked: inspect the saved data and explicitly cancel the draft. This is duplicate protection, not a general offline synchronization queue. Local storage may be unavailable; the form offers download and keeps in-memory inputs. No credentials are written into the draft key or payload.

## Pagination

A query can declare `"pageState":"transactionsPage"` alongside its fixed `"limit":25`; declare `"transactionsPage":0` in app state. Add `{"id":"pager","component":"ui.pagination","props":{"query":"transactions","label":"Transactions"}}`. All lists/tables/pickers using that query share the page. The new empty expense template includes pagers on its three screens; existing stored templates are not rewritten.

The pager exposes First/Previous/Next/Last, a range and page count, works for viewers and wraps on phones. It is disabled while designing, saving, confirming deletion or holding a dirty form. Changing a query's filter state resets its page to zero; unrelated state remains unchanged. Page indexes must be integers 0–9999. The effective page clamps to the available last page after deletions or filters shrink results. Empty results have page 0, pageCount 1 and range 0–0. Counts and sums cover all filtered rows, independently of the visible page. Sorting runs first; text comparisons use ordinal ordering and ties use stable row identity when sorts are declared, so UI and MCP page boundaries agree. Queries without `pageState` keep the first bounded slice.

Selection persists across pages: picker/detail components project the selected record through the same query filters rather than searching only the displayed rows. A selected option is retained in the picker when it is outside the current page. Removed or newly excluded selections show the existing unavailable-record hint. Record actions validate query membership independently of pagination, and receipt replay/undo still operate on the native database revision.

MCP `query_app_records(query, state_json="{}", record_id?, vault?)` and `POST /api/apps/query` share the pure query engine. For example, `state_json="{\"transactionsPage\":1}"` requests the second page. Responses include `path`, `appRevision`, `dataRevision` and `result`; result includes `count`, `sum`, `rows`, `properties`, `titleProperty`, `page`, `pageCount`, `offset`, `limit`. Optional `record_id` projects only that record if it still matches the query and adds `result.recordId`; page metadata still describes the ordinary collection. This projection is not an unfiltered file lookup. State overrides must name declared states and match their scalar types/bounds. Invalid pages, queries and state return hints/errors without writing.

These are live bounded file queries, with existing limits of 10,000 source rows/database, 2 MB/database and 4 MB combined sources. Clients may observe inserts/deletes between requests; there is no pinned historical snapshot or indexed pagination service. Returned revisions identify the root and target database read for that response, while relation sources are independent current reads. Future indexed and cross-device/offline work remains AP5.

## Relation-aware forms

Add a native relation property (for example `{"id":"people","name":"People","type":"relation","database":"App/People.database.json"}`), declare a query for that target database, then add a field to a save action:

```json
{"property":"people","query":"active-people","required":true,"maxItems":2}
```

The field query must exist and target exactly the native relation database. Optional `maxItems` is 1–100 (default 100). `maxItems:1` replaces the previous selection; multiple selectors retain other selections across search and option pages. The stored value is always a unique string-ID array, including single selection; optional clearing stores `[]`, while required relations reject empty arrays. Selected IDs must currently match the configured target query. Scalars, nested arrays, duplicate/unknown IDs, excluded records and over-limit selections are rejected without writing.

The shared picker searches native titles case-insensitively (up to 200 characters), respects target filters and sorting, and pages using the target query's 1–100 row limit. Paging works even if that query has no pageState and is local to the picker. Search/paging alone does not dirty the form or mutate global state. Selected records appear as removable titled chips, including selections outside the visible option page. Missing references show `Unavailable record (id)` and remain intact until the user removes or repairs them. Saving unrelated fields still validates all declared relation selections; resolve an unavailable selection before saving.

Native lists, tables and detail views display relation titles for explicitly declared database paths. Titles follow target renames while the stored IDs remain unchanged; undeclared/missing targets never trigger an implicit file lookup. Only the first 100 IDs in unusually large legacy values are displayed, with an overflow count; the form preserves those values and offers explicit clearing or repair in the database editor. New writes are capped at 100 selections per field. File/rich editing and custom relation-row layouts remain later work.

`get_app_relation_options(action, property, state_json="{}", search="", page=0, vault?)` and `POST /api/apps/relations/options` share the same pure option query. The response wraps `path`, `appRevision`, `dataRevision` and `result`; result contains `query`, `property`, `required`, `maxItems`, `count`, `page`, `pageCount`, `limit`, `offset` and `options:[{id,title}]`. The revision is for the target source read for that response. Readers can inspect options but cannot submit record commands; account/vault permissions remain unchanged.

For writes, use the existing `prepare_app_record_action` with relation ID arrays in `values`, followed by the exact prepared command/key. The server rechecks target membership at preparation; the native source database revision is guarded at commit. This is not an atomic foreign-key constraint across files: concurrent deletion after preparation may leave an unavailable relation, and no target data, backlink or cascade is written. UI validation detects missing/excluded targets on the next save while preserving inputs. Rollups keep using the native relation arrays through the existing evaluator.

Relation arrays persist in the same account/vault/form-scoped draft mechanism. Schema-compatible arrays survive reload and editing; malformed arrays or arrays in scalar fields block recovery and remain downloadable until explicit cancel. No new credentials or background write capability is passed to custom JSX.

## Native file fields

Add a native `files` property to a database and configure a save action field:

```json
{"property":"receipts","folder":"Assets/Receipts","extensions":[".pdf",".png",".txt"],"maxBytes":1000000,"maxItems":2,"required":true}
```

`folder` is required, vault-relative and canonical: no protocols, absolute/backslash paths, empty/dot/traversal segments or internal `.git`/`.trash`/`.obsidian` areas. `extensions` is optional (1–20 unique lowercase suffixes such as `.pdf`); matching is case-insensitive by filename, not a content inspection service. `maxBytes` is optional (1–4,000,000; default 4,000,000). `maxItems` is 1–100 (default 100). Required selections must contain a path; optional clearing writes `[]`. Single selection still stores a native path array.

The picker searches current file names/paths, pages 25 options at a time, and only shows existing files within the exact configured folder boundary and extension/size limits. It reads metadata rather than attachment bytes. Selected files remain while searching/paging; unknown/deleted files are shown without removing their stored links. Save rechecks current file existence and policy, rejecting missing/out-of-policy paths while retaining inputs. Lists/tables/details offer authenticated downloads, including for readers. New writes are bounded to 100 files/field; unusually large legacy values are retained with only 100 displayed links.

**Upload a file** is an explicit immediate file write, separate from saving a database record. It requires writer permissions and the captured app revision. The server derives a SHA-256 content prefix plus a sanitized original filename under the field folder. The same bytes/name reuse that file without a new revision; a different existing payload at that derived path causes a conflict. Names are capped at 120 characters without separators/control characters, normalized and sanitized; extensionless names receive `.bin`. Native limits apply: binary at most 4 MB and strict UTF-8 text at most 1.5 MB, further lowered by maxBytes. Type comes from the native filename handling.

Record save, replay and undo only modify the source database. Cancelling the form, losing a response or undoing the record does not delete an uploaded file. Unattached uploads stay in the vault for intentional cleanup through existing file tools. Uploading disables save/cancel/navigation until its response is handled; failed upload retries reuse the same file bytes/name. Form drafts store paths only, never base64/File data. After process loss, reselecting the same file reuses the deterministic path; there is no general offline binary upload queue.

`get_app_file_options(action, property, search="", page=0, vault?)` and `POST /api/apps/files/options` return `{appRevision,result}`. Result includes folder/selection rules, count/page/pageCount/offset/limit and metadata options with native path, name, size and file revision. Search is a case-insensitive substring up to 200 characters; page is 0–9999; browsing supports up to 10,000 vault files. No contents or credentials are returned in option results.

`upload_app_file(action, property, app_revision, name, base64, vault?)` and `POST /api/apps/files/upload` return `{path,revision,size,contentType,replayed}`. This is a write capability; even a content-identical retry requires writer scope. Attach the returned path with the existing `prepare_app_record_action` and exact `submit_vault_command` flow. UI/MCP share field validation. Source database revision checks remain atomic at commit; referenced files are checked at preparation rather than locked across files. Subsequent file deletion or moves can still change availability under the existing native semantics.

Web downloads use the normal download flow; Capacitor uses the existing native export/share sheet. Context checks prevent an account/vault switch from exporting a stale response or attaching an upload to another form. These controls apply to trusted native components; custom JSX does not receive upload bytes or unrestricted file callbacks. No production data or existing app version is migrated.

Typed moves rewrite configured file folders and native files arrays in current and recoverable database rows, preserving unrelated literal content. Individual files moved outside the configured folder can still require an intentional field-policy update before another form save.

## Native rich text properties

Set a native text property to `{"id":"notes","name":"Notes","type":"text","contentFormat":"markdown"}`. The database property settings offer the same **Text format → Markdown (rich app field)** choice. A normal save action field `{ "property": "notes", "required": true }` then mounts the shared React rich field. Existing plain text fields are unchanged.

Visual mode provides headings, bold/italic, bullets, ordered/check lists, quotes, code and local undo/redo. Source edits the literal Markdown; Preview renders an inert subset. Advanced syntax falls back to Source to avoid losing its original representation. Mode changes do not update the record. Actual visual edits may normalize Markdown formatting. Values remain strings (maximum 10,000 characters); required rich values cannot contain only blank formatting. Over-limit source remains recoverable and cannot be saved until shortened.

App collections/tables/details render Markdown without fetching images or mounting HTML/React/formulas. Raw HTML displays as text, image syntax displays alt text, tasks are noninteractive glyphs, and code/diagrams stay code. Safe external links open on click with opener isolation. Available vault-relative links use the host's existing dirty-navigation guard; missing destinations show a hint. Editor previews do not navigate to vault files. Heading links are reserved for a later extension. Native database grids retain their ordinary string-cell editor in this slice.

MCP uses the same native property metadata and exact string values. `query_app_records` returns both; `prepare_app_record_action` validates declared fields and prepares the usual revision-checked operation. Submit/retry/undo through the command tools as before. No additional tool or alternate storage model is required.

## Native record sections and field slots

`ui.record-form`, `ui.records`, `ui.record-table` and `ui.record-detail` accept `recordLayout` on a node or variant, outside `props`:

```json
{
  "columns": 2,
  "sections": [
    {
      "id": "essentials",
      "title": "About this record",
      "description": "Arrange native fields for the task at hand.",
      "fields": [
        { "property": "name", "label": "Entry title", "help": "Use a clear description.", "span": 2 },
        { "property": "amount" }
      ]
    }
  ]
}
```

This example is a view layout, or a form whose save action declares exactly `name` and `amount`. Forms must include **every declared action field exactly once**, including optional fields; unknown/non-action fields fail validation. Layout order and aliases do not change action field IDs, required/range/file/relation rules, defaults or stored values. Errors continue to identify the native property name. Views may select a subset and show native calculated values. Native rich/file/relation renderers remain in use.

Limits: 1–3 columns, 1–10 uniquely identified sections, and 1–30 distinct property slots in total. Titles/labels are at most 100 characters; descriptions/help are at most 500. A label cannot be blank. A slot span is 1..columns and defaults to one. Field grids and spans collapse to one column below 768px. Tables flatten slot order into columns and render section titles/descriptions as grouped headers, with labels/help on individual headers; they retain horizontal scrolling. Use either table `fields` or `recordLayout`, never both. Existing record headers and edit/delete actions remain outside the field slots.

An instance layout replaces the complete inherited layout. Clearing it reveals the nearest variant's layout. **Record layout (JSON)** in the inspector edits the local override; Apply validates, Publish commits explicitly, and **Reset properties and JSX** also removes the local layout. Variants must declare a native query/action when defining a layout so referenced property IDs can be validated. A replacing JSX presentation and a native layout cannot be combined on the same resolved node. Arbitrary repeated component trees and drag/drop layout authoring remain future builder work.

MCP discovers the layout contract in `get_app_component_catalog`, reads it with `read_app_composition`, validates/prepares with `prepare_app_composition`, then publishes/retries/undoes through the normal command tools. These operations share the UI parser. Layout publication writes only `Mindspace.app.json`; record actions retain their independent native database commands, revisions, drafts and permissions. No migration or automatic template/vault rewrite runs.

## Multi-step actions and companion records

UI-only actions can compose named navigation/state actions:

```json
{
  "clearSelection": { "kind": "set-state", "state": "selected", "value": "" },
  "home": { "kind": "navigate", "screen": "overview" },
  "finished": { "kind": "sequence", "actions": ["clearSelection", "home"] }
}
```

The graph supports up to 12 expanded leaves and depth four, including leaves. Navigation may occur only once, last. Missing actions, cycles, oversized graphs and record writes in UI-only sequences fail validation. Planning computes a full next state before applying it, including native query-page resets when a filter changes. State and navigation remain client-local; they do not create writes or receipts.

A native `save-record` action may add `steps` and `onSuccess`. For example, after declaring the `transactions` and `companions` queries and appropriate native columns:

```json
{
  "save": {
    "kind": "save-record",
    "query": "transactions",
    "fields": [{ "property": "name" }, { "property": "amount", "min": 0 }],
    "steps": [{
      "id": "ledger",
      "action": "saveCompanion",
      "values": {
        "name": { "input": "name" },
        "amount": { "input": "amount" },
        "parent": { "record": "relation" }
      }
    }],
    "onSuccess": "finished"
  },
  "saveCompanion": {
    "kind": "save-record",
    "query": "companions",
    "fields": [
      { "property": "name" },
      { "property": "amount", "min": 0 },
      { "property": "parent", "query": "transactions", "maxItems": 1, "required": true }
    ]
  }
}
```

This is an app fragment, not an installer. The companion database's `parent` property must be a native relation targeting the primary database; its declared selection query validates the newly staged parent. Queries/required fields must agree with the real native schemas and filters. Map **every** target action field, including optional fields. Bindings are `{input: primaryFieldId}`, `{state: declaredStateId}`, `{record: "id"}` (string), `{record: "relation"}` (single-ID array), or `{value: literal}`. Literals support bounded native values/arrays, not executable expressions. Targets must be leaf save actions without steps or post-success effects.

Up to eight companion steps run in order after primary validation. IDs have the format `<action-length>-<action>.<primary-ID-length>-<primary-ID>.<step-ID>` and must fit the native 100-character limit. Use the IDs returned by queries/prepared operations. The namespace prevents collisions between workflows and dotted IDs. A companion with that identity is updated; a missing one is created. `when: "create"` runs a step only for primary creation. Stable action/step IDs should be retained across definition edits. No history is automatically backfilled and there are no implicit cascades when deleting a parent.

All steps reuse native type, required/range, relation/file and query-scope validation. Same-file changes are staged and coalesced into one revision-checked operation. Different databases receive one operation each, submitted together as **one command**, with a 1.5 MB aggregate UTF-8 text limit. A failed step returns no operations; a stale changed database rejects the entire commit. Retry the exact persisted operations/key; undo restores all changed databases together. Primary form revisions are retained; companion revisions are fetched during preparation. App/read-only relation/file dependencies are checked at preparation time without a cross-file read lock. Uploaded attachments have their existing separate lifecycle and remain after undo.

`onSuccess` names a UI action/sequence. The form runs it after confirmed commit, including receipt recovery, once per completion. Cancel and failures do not run it. If the app definition changed, follow-up UI effects are skipped with a hint. Undo restores data rather than transient filters/navigation. Literal state changes and final navigation are supported here; this is not a persistent workflow scheduler or arbitrary script runtime.

MCP uses **`prepare_app_record_sequence`** with the usual `change_json` (`action`, `id`, `mode`, `values`, `state`), current `app_revision` and primary `data_revision`. It returns `{operations, effects}` without writing. Submit **all** operations together through `submit_vault_command`; use the same payload/key for retry and `undo_vault_command` for undo. UI-only plans accept `{action,state}` and omit `data_revision`, returning an empty operations array. The browser uses `/api/apps/actions/prepare` through the same engine. `prepare_app_record_action` deliberately rejects companion workflows to prevent accidental partial saves. Read-only users may inspect/prepare plans; committing still requires writer scope in the approved vault.

## Native reusable presets

App instances and variant bases can reference `preset:id`, backed by a vault `.app-component.json`. Promotion keeps native controls, live bindings and instance children while extracting static defaults into a versioned reusable definition. Latest follows publications; `release` can pin one of five retained versions. The builder includes promotion, source publication, definition selection and release pins, with the same receipt/undo flow and MCP preparation parity. See [native app component definitions](../APP-COMPONENT-DEFINITIONS.md) for the format, tools and first-slice limits.

## Visual native component arrangement

The builder now includes a screen outline, typed native insertion, destination slots, sibling/cross-screen moves, confirmed subtree removal and grid/stack layout controls. Native grids accept optional `mobileColumns` (1–2 below 768px, default 1), alongside desktop `columns` (1–4). Components retain stable IDs, bindings, overrides and native data behavior. The shared `prepare_app_structure` MCP tool and HTTP endpoint prepare the same validated root update. See [visual structure authoring](APP-STRUCTURE.md) for controls, edit payloads, revision/undo behavior and limits.
