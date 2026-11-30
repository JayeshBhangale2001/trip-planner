# Reusable components inside record rows

A native `ui.records` list can use a `row` slot to replace its default body with a small component tree. Each matching record on the current page renders the same logical template with its own values. Native filters, sorting, pagination, calculations and full matching counts/totals remain authoritative. No records are copied into the app source.

In **App builder**, select a native record list and click **Create row template**. The designer inserts a reusable card containing the first two native fields. Select its children through the outline and use the existing slot insertion, layout and arrangement controls. A **Row field value** component offers a property selector from the containing query. For headings/text/metrics, use **Row data binding → Presentation property → Row field → Apply row binding**. Choose **No row binding** to clear that row binding. Apply/insert changes remain local until **Publish app**.

An empty list displays a labelled template preview with field placeholders in the designer. Runtime keeps its normal empty hint and renders no invented records. Source IDs identify logical template components; rendered instances use stable native record IDs. Selecting a template component edits all its rendered instances, while different template nodes retain independent overrides.

```json
{
  "id": "entries",
  "component": "ui.records",
  "props": {"query":"transactions","editForm":"entry-form","deleteAction":"remove"},
  "slots": {
    "row": [{
      "id":"entry-card","component":"ui.card",
      "slots":{"content":[
        {"id":"entry-title","component":"ui.heading","bindings":{"text":{"row":"name"}}},
        {"id":"entry-total","component":"ui.metric","props":{"label":"Total"},"bindings":{"value":{"row":"total"}}},
        {"id":"entry-notes","component":"ui.record-value","props":{"property":"notes","showLabel":false}}
      ]}
    }]
  }
}
```

`ui.record-value` reads a declared native property. Its optional label overrides the displayed field name; `showLabel` defaults to true. Markdown text uses the inert rich renderer, files use native file links, relations use readable labels only from declared app databases, and computed fields show native calculated values. Missing/null cells show a placeholder. Scalar `{row:"field-id"}` bindings convert text targets to text and preserve other primitive types; missing/null cells use target defaults. Arrays/files/relations should use the native value component. Invalid actual scalar values show a recoverable component hint rather than writing anything.

Rows support native stacks, grids, cards, headings, text, metrics, dividers, field values and explicit global UI buttons, including compatible native variants/presets and existing declarative JSX overrides. Catalog entries advertise `rowSafe`, `rowBindings` and list `rowTemplate` limits. Buttons/JSX actions reference declared global navigation/state actions, with existing dirty-form guards. Native edit/delete buttons stay outside the custom row body, use the correct record ID and retain the normal form/confirmation workflow. Row templates cannot choose write targets from record data or run arbitrary scripts.

Promote a published row component through the existing native preset editor. Promotion extracts static defaults and leaves row bindings/children on its instance; it never captures a first row's content. Reuse/version pins work as before. Field-value definitions report contextual `rowFields` dependencies; actual host queries must contain those fields. Incompatible unpinned publications and scope escapes are rejected.

## MCP and publication

No separate row-write API is introduced. Use `get_app_component_catalog`, `read_app_composition`, `prepare_app_composition`, native preset tools and existing command receipts. `prepare_app_structure` can insert/move/remove template nodes through the native `row` slot. It also supports:

```json
{"kind":"bind-row","node":"entry-title","property":"text","field":"name"}
```

Omit `field` or set it to `""` to clear an existing row binding. Clearing does not silently remove a state/query binding. The HTTP endpoint `/api/apps/structure/prepare` accepts `{edit,expectedRevision,vault}` with the same payload. Preparation is read-only. Submit the returned operation with a stable `submit_vault_command` key; retry the exact payload/key and undo through `undo_vault_command`. Writer/account checks, source revision guards and scoped form drafts remain unchanged.

Limits: 40 component nodes per row template, query page limit at most 50, and 2000 configured expanded native component instances across app templates. Existing 300-source-node/depth-16 app limits remain. Limits and field/type checks apply even to empty lists, during both resolution and publication. Native `recordLayout` or replacing JSX on the list itself is exclusive with a nonempty row slot; individual template children may use declarative JSX. A query/definition/schema change still uses the existing preparation-time dependency checks rather than a universal read lock.

Nested repeaters, forms/inputs/pickers/pagers/details inside rows, `library:id` row components, full executable JSX, persistent workflows and durable designer drafts are later work. Notes, canvas, existing native lists/tables and field-section JSON layouts continue to work. Branch APKs require the matching backend contract until merged/deployed.
