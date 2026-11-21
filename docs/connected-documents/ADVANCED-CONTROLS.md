# Advanced controls, forms and connected views

Progress is tracked only in [the implementation master plan](../plans/IMPLEMENTATION-MASTER.md). This guide describes the implemented M1 contract.

Controls support text, number, checkbox, date, select, multi-select, range, record and records. Multi-select/records values are lists of distinct strings. Record selectors use a declared database binding and retain row IDs across label changes. `recordLabel` selects a label column by ID/name; the title is the default. Missing selections show an inline hint and remain stored until explicitly replaced or cleared.

Block settings exposes required, numeric bounds/step, date bounds, option/record sources, custom validation/messages, and visible/disabled formulas. Form children have their own settings panels; JSON remains an advanced option.

```json
{"id":"destination","type":"control","property":"Destination","text":"Place","control":"record","binding":"places","recordLabel":"name-column-id","required":true}
```

`visibleWhen` and `disabledWhen` use the existing bounded formula language. Standalone controls refer to page values such as `prop("Include notes")`; form children can also read drafts such as `prop("Input.Include")`. Hidden fields retain drafts but hidden/disabled fields are excluded from submission. Condition errors fail closed and display a hint. These input/presentation rules do not replace vault permissions or database property constraints.

Form fields default to required for compatibility; set `required:false` for optional fields/checkboxes. Optional omitted checkboxes default to false. Types, real ISO calendar dates, bounds, steps, distinct options and record IDs are checked without silently coercing text to numbers. `validate` can reference `Input.<property>`, other inputs and page/table context. Optional empty values skip value validation. Range controls default to 0–100.

Ordinary authoring binds `action.form` to the configured form ID, so its rules also apply to MCP execution without a form ID. Deleted bound forms prevent execution until restored/reconfigured. `validate_document_form` previews field errors and sanitized inputs without writing; `run_document_action` accepts `form_id` and uses the same validator. Invalid/disabled submissions leave data unchanged. Failed writes keep form inputs.

## One control, several views

Database/map/chart blocks accept `filter` and optional `viewId`:

```json
{"id":"regional-places","type":"database","binding":"places","filter":"empty(prop(\"Regions\")) or contains(prop(\"Regions\"), prop(\"Row.region-column-id\"))"}
```

Use that filter on a map and chart to drive all three from one Regions multi-select. Row references support `Row.id`, stable column IDs and names. The saved view applies first; the page filter applies afterward. Controls never overwrite the source database or saved shared view. Invalid filters show no rows plus a hint, instead of exposing an unfiltered result. Embedded views update in place so pending cell drafts/save errors survive filter changes. A selected map card must belong to its filtered result.

`query_document_view` exposes identical rows, counts and errors through bounded MCP pagination. Reads resolve only approved bindings in the current vault. Existing native/database CRUD tools configure every rule and field; capability discovery lists the new controls and rule names.
