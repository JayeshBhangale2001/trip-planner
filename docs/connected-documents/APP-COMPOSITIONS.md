# Composable apps — AP1 foundation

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
| `ui.records` | `query`, optional `titleProperty`, `empty` | — |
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

**Publish app** validates on the server, checks the source revision, and submits the exact prepared operation through the shared app command service. Preview/validation never run record writes. Runtime named actions in AP1 are navigation and typed state assignment only. Builder preview disables those actions and inputs so selecting a control does not execute it.

A stale publication preserves the local draft and rejects the write. **Discard draft** adopts current server source. Pending publication exposes retry with the exact frozen key/payload; it uses the existing receipt replay and undo service. Gym and compositions now share that command client. Undo is revision checked and cannot overwrite newer edits. Unpublished inspector drafts remain in memory while mounted, with a browser unload warning; process-durable drafts are not claimed. Reload recovery applies to attempted commands through existing session storage, not unapplied editor fields.

Malformed version-2 compositions offer source recovery and the vault route. Generic `read_file`/`write_file` remain available for malformed JSON that cannot be classified as version 2. Writes through these generic file tools are still untrusted input to the runtime parser.

## Queries and state

Queries reference safe native database paths. Filters are strict equality on raw stored values and can reference a literal or declared state. `skipWhenEmpty: true` explicitly makes a text-state filter optional while blank. The starter uses that contract for category filtering.

Results supply total `count`, optional native-number `sum`, and bounded rows. Metrics bind to `{query, field:"count"|"sum"}`; properties can also bind to `{state}`. Record lists use the same query results, including native property names. Totals include all matching rows; the displayed list is capped by the query limit. Formula/relation evaluation, sorting, pagination and record mutations/forms belong to AP2.

Bounds: 500,000 app source characters, 300 nodes, nesting 16, 12 screens, 100 entries per configuration dictionary (50 properties/state), 10 filters/query, 1–100 displayed rows/query, 10,000 source records/database, 2 MB source/database and 4 MB combined query sources. Backend dependency loading also caps combined data/library bytes at 4 MB and definitions at 100. Sums are finite and bounded. Invalid references/types/slots/JSX show hints, not silent reinterpretation.

Typed vault moves rewrite query database paths (and v1 diary data paths); titles, literals and JSX strings are preserved. Library references use stable identities. Raw paths embedded in custom JSX are not automatically rewritten.

## MCP and publication

Catalog contains 110 tools after AP1.

- `get_app_component_catalog`: discover typed built-ins, defaults and slots.
- `get_app_composition_starter`: get app/database files without writing; install using create-only command operations.
- `read_app_composition`: read validated source and current revision from the approved vault.
- `prepare_app_composition`: validate new source and prepare one update operation without writing. Submit through `submit_vault_command`; retry the same payload/key; undo through `undo_vault_command`.

The UI prepare endpoint and MCP use the same service and bundled pure validator. Account/vault permissions are enforced on reads and commands. Refresh connector tool discovery after deployment to expose new tool names.

## Explicit follow-ups

AP2 adds typed record forms/actions, richer queries and data-component slots. AP3 adds visual composition, promotion/version evolution, multiple app launchers and advanced component authoring. AP4 composes Gym/study/expenses from those capabilities. Arbitrary JavaScript/hooks/imports remain behind a later isolated runtime; AP1 JSX uses the existing declarative tags and bounded formula expressions. No production vault content is seeded or converted by this PR.
