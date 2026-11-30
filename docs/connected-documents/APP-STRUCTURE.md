# Visual app structure authoring

Open **App builder → Structure and layout**. The screen outline selects a component; the preview and existing inspector select the same stable instance. Choose a **Destination slot** in any screen. Native stack, grid and card containers expose `content`; native variants and presets inherit those slots.

Expand **Insert a component**, choose a native catalog component, compatible variant or reusable native preset, and enter a unique ID. The panel offers typed properties and existing query/action/state/form selectors. Insertions change the local preview; use **Publish app** to save. They never create missing databases, actions or state. After insertion, the normal inspector provides bindings, native record layouts, JSX overrides and preset promotion.

For a selected child, **Move earlier/later** reorders its siblings. **Move to destination** moves its complete subtree, including local overrides and bindings, into the selected slot. A blank position appends. A numeric position is zero-based **after removing the moved node from its old slot**, so moving sibling 0 to position 1 places it after the previous sibling 1. Moving across screens switches the preview to the destination screen.

**Confirm subtree removal → Remove component** removes the instance and its descendants. Screen roots are protected. A referenced form cannot disappear while table/list edit controls still target it. Rewire those references first. Deleting UI components does not delete database rows, queries, actions or reusable definitions.

Select a grid to configure **Desktop columns** (1–4) and **Phone columns** (1–2, below 768px). The existing phone default remains one column. Select a stack for **Stack spacing** (0–64). **Apply layout settings** previews explicit instance overrides; bindings on those properties must be removed explicitly before fixed overrides. Reset through the normal instance inspector to restore inherited settings. Nested grids set their own column variables independently.

Keyboard users can tab through the outline, selectors and move buttons; dragging is not required. Pending saves, read-only accounts, dirty forms, unapplied inspector edits and definition drafts lock structural editing. Changes remain local until publication. **Discard draft** restores the saved app; **Undo last change** restores a confirmed publication when revisions permit it. Interrupted publications recover with the same command key/payload. Designer drafts are guarded within the session, not durably stored across reloads.

## MCP / HTTP

`prepare_app_structure(edit_json, expected_revision, vault?)` and `POST /api/apps/structure/prepare` use the same pure editor and validation as the builder. HTTP accepts `{edit, expectedRevision, vault}`. Read the current app revision first; preparation returns one root-app update operation without writing.

```json
{"kind":"insert","parent":"overview-root","slot":"content","index":1,
 "node":{"id":"daily-focus","component":"ui.text","props":{"text":"One useful thing today"}}}
```

```json
{"kind":"move","node":"daily-focus","parent":"records-root","slot":"content","index":0}
```

```json
{"kind":"layout","node":"metrics","columns":3,"mobileColumns":2}
```

```json
{"kind":"remove","node":"daily-focus"}
```

For a stack layout use `gap`. Inserted nodes may carry existing supported bindings, child slots, record layouts, JSX and release pins; all are checked by the normal composition parser. The editor enforces app-wide unique IDs, supported native slots, no cycles, depth 16 and at most 300 nodes. Source and dependency limits are unchanged. No edit executes actions.

Submit the exact returned operation through `submit_vault_command` with a stable key. Retry that exact payload/key after an interrupted response; use `undo_vault_command` to undo. Writers and approved-vault/account boundaries are enforced at commit. Read-only users can inspect/prepare but cannot publish.

This is native tree/container authoring. Existing Markdown, canvas, `library:id` components and `.app-component.json` presets remain supported. Native record field-section JSON editing remains available. Arbitrary repeated row component trees, style tokens, drag/drop and full executable JSX are separate follow-up work.

## Row-scoped trees

Native record lists now expose a `row` slot with a bounded presentation tree. The designer can create a template, insert field components and apply explicit `{row:propertyId}` bindings. `prepare_app_structure` accepts `kind: "bind-row"` with `node`, presentation `property` and optional `field`; omitted/empty field clears only a row binding. Scope/field/target checks use the same validator as publication. See [row components](APP-ROWS.md) for limits, native value rendering and reusable preset behavior.
