# Connected documents

Native pages are `.mindpage.json` files: versioned data rendered by React inside the existing Angular shell. The .NET backend, Capacitor APK, OAuth, per-user vault isolation and original file formats remain in place.

## Authoring

Choose **New connected page**, then write in the text block. Type `/` in an empty block or choose **Insert block**. Block handles expose settings, ordering, duplicate and recoverable deletion. Existing files open in Read; explicit controls/buttons/forms can operate in Read when the vault is writable. Structural page edits require Edit.

Page settings offers properties, database bindings, action definitions and a reusable restricted-JSX registry. Block settings offers labels, formulas, controls, database/action/component selectors, HTML source and an advanced JSON escape hatch. Source JSON is always available in a complete vault export. Markdown export is a readable snapshot with labelled placeholders for interactive blocks; it does not round-trip the application functionality.

Two synthetic examples are in `samples/welcome-vault/Connected/`: Explore India and Workout logger. They demonstrate connected tables, formulas, controls, buttons, HTML, React components, an interactive map and a volume chart.

## Storage contract

A native page contains `version: 1`, `kind: "mindspace-document"`, `id`, `title`, `properties`, `blocks`, `bindings`, `actions` and `components`. Blocks have stable `id` and `type`, optional `text`/Tiptap `rich` content, children and type-specific settings. Properties use the existing formula value types. Files remain authoritative; database layouts and action receipts are additive version-1 fields.

Supported blocks: paragraph, heading, bullet, task, toggle, callout, divider, image, link, database, formula, control, button, form, HTML, component, map, chart and columns. Nesting and total source sizes are bounded. Invalid source displays an error without overwriting the file.

Saved file/folder moves update typed bindings, action targets, native attachment/link blocks, database relations, rich-page cells and button definitions. User prose and component source are not searched/replaced. Legacy external edits that move files outside Mindspace still require repairing path references; a universal file-ID migration has not been introduced.

## Formulas and controls

Use the existing bounded formula language everywhere:

```text
prop("Price") * prop("Quantity")
sum(prop("trips.total"))
prop("places.Count")
prop("Row.Weight") * prop("Row.Reps")
```

A database binding alias plus a stable column ID returns a list of calculated column values. Display names also work, but stable IDs survive renames. A rich row document binds `parent` and stores `Parent row`; `Row.Name` and `Row.column-ID` resolve reactively. Formula blocks have unique names and can depend on one another. Cycles/missing references display errors, without mutation during render.

Controls persist explicit property changes. They support text, number, checkbox, date, select and range. Database form views and document form blocks keep input drafts until a successful submit. Formula columns, relations, rollups and existing Markdown inline fields remain supported.

## Actions and recovery

Action definitions contain an ID, label, optional disabled formula, optional bound database target and a sequence of operations. Defining an action does not run it. UI buttons, HTML bindings, component buttons and MCP call the same shared reducer.

Document operations: set-property, append-block, update-block, trash-block and restore-block. Database operations: create-row, update-row, trash-row and restore-row. Row values can be literal or computed from `Input.field`, `Row.field` and page/table values. Database buttons pass `Input.rowId` and must target their current database. Map buttons also supply selected record property names as inputs.

Each action targets **one file**, so all operations either validate and write together or leave that file unchanged. Cross-file transactions are not supported. Revision checks reject stale writes. The last 100 action keys are stored with the target for lost-response retries. Reuse the same key for a retry; use a new key for an intentional new action. This is bounded retry protection, not an indefinite audit ledger.

Deleted blocks/records remain in recoverable file-local trash. Native buttons explicitly confirm trash actions. HTML buttons cannot bypass that confirmation: use a native button for trash. Undo/redo covers page edits in the current session; saved database-action recovery uses record trash/restore or a configured compensating action. Failed writes retain the draft/inputs and keep editing mode active.

## HTML blocks

HTML is part of the document layout and can bind to surrounding data:

```html
<h3>Trip budget</h3>
<strong data-ms-property="Trip budget"></strong>
<input type="number" data-ms-input="amount" />
<button data-ms-action="add-day">Add a day</button>
```

Imported scripts, frames, forms and event handlers are stripped. Only the trusted binding bridge executes inside an opaque-origin sandbox with restrictive CSP. The host validates the source window, per-instance channel and declared action. Messages cannot read tokens, select a different vault or request arbitrary operations. A block can read calculated/stored properties and request a defined action; broad filesystem/DOM/network access is not provided. Rendering HTML never performs a write automatically.

## Restricted JSX components

Components render native React elements through a bounded declarative parser:

```jsx
<Card>
  <Heading>Travel budget</Heading>
  <Value property="Trip budget" />
  <Text>{prop("Days") * prop("Daily budget")}</Text>
  <Button action="shortlist">Add to trip</Button>
</Card>
```

Tags: Card, Heading, Text, Badge, Button, Image, Stack, Columns, Value, Divider, Link. Bindings use formula expressions, literal attributes and declared action IDs. Definitions have stable IDs and version numbers; malformed source is rejected and calculation/render errors show the configured fallback. They are not arbitrary JSX/TSX programs: imports, hooks, event-handler code, loops and runtime package loading are not enabled. This boundary prevents custom author code from freezing the authenticated page or gaining its privileges. Existing arbitrary HTML attachments keep their existing isolated viewer, separate from these declarative blocks.

## Grid and map

See [grid capabilities](GRID-CAPABILITIES.md). Table layouts persist by stable view/column/row IDs. Read-time changes are personal to the device; Edit changes the saved view. Ordinary Markdown tables retain GFM content and store explicit presentation in an inert `mindspace:table-layout` comment. Reset to auto-height to reveal all wrapped content; open record details for complex cells.

Native maps load Leaflet lazily, plot numeric Latitude/Longitude columns, support drag/pinch/zoom and expose selected place cards and actions. OpenStreetMap attribution stays visible. Tile access uses the device's network and the provider's normal tile policy; no tile scraping/offline bulk download is added. If tiles fail, markers and accessible place selection still work. Photograph URLs/attachments remain references, not repeated base64 data. The bar chart is a lightweight first-party view of a selected numeric/formula column, separate from licensed grid charting.

## MCP

Seven additional tools ship in the actual catalog, with OAuth scope metadata and object output schemas:

- `get_document_capabilities`
- `create_document`, `read_document`, `write_document`
- `edit_document_blocks`
- `run_document_action`
- `export_document_markdown`

`write_document` configures all properties/bindings/controls/actions/component definitions and nested blocks; `edit_document_blocks` provides atomic focused edits. Existing `read_database`, `write_database` and `update_database_item` cover view layouts, form views, document/button columns and formulas. `run_document_action` requires expected revisions and a retry key; trash additionally needs `confirm_trash=true`. UI and backend use the bundled shared schema/calculation/action implementation. Discovery regression tests verify these tools are actually returned by `tools/list`.

## Compatibility and delivery boundaries

The React document surface is incremental. The navigation shell remains Angular; rewriting it provides no extra document capability and is not bundled into the storage/runtime change. Existing Markdown, HTML, databases, canvas, maps, Excalidraw and attachments continue to work. There is no collaboration subsystem or Enterprise grid purchase.

This implementation does not claim all Coda/Notion/AG Grid functionality. Arbitrary JavaScript calculation runtimes, unrestricted React packages, a universal file-ID migration, cross-file transactions, an index beyond the existing server SQLite storage, background automation/Packs adapters and a full React shell migration remain separate architectural milestones. They must retain the same permissions, recovery and compatibility gates before release.

## Verification fixtures

The examples and screenshots contain synthetic data. The browser suite exercises desktop and 360×800 controls/actions, declarative HTML and React, offline map selection, failed-save retention, table preferences and a 10,000-row virtualization fixture. Backend tests execute the shipped gym and India examples using the same bundled formula/action engine, in addition to real MCP catalog discovery. Successful builds alone do not establish device interaction parity; the Android CI artifact is separately compiled from the same source.

Component authoring retains up to five prior sources. Instances can pin a retained version or disable rendering from block settings. Normal page undo preserves retry receipts. Failed document saves expose Retry, Download draft JSON and an explicitly confirmed reload, so recovery does not depend on copying text out of a broken editor.

Advanced control types, conditional forms and page-driven view filters are documented in [Advanced controls](ADVANCED-CONTROLS.md). `validate_document_form` and `query_document_view` expose their shared behaviour through MCP.

Formula authoring, dependency inspection, clock policy and inline atoms: [FORMULAS.md](FORMULAS.md).

Explicit Markdown promotion, original-source recovery and portable exports: [PROMOTION-AND-EXPORT.md](PROMOTION-AND-EXPORT.md).
