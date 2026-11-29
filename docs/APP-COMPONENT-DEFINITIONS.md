# Reusable native app components

In **App builder**, select an instance and expand **Promote published instance**. Give it an unused ID and `.app-component.json` path, then promote. The definition and app rewire are saved together; **Undo last change** restores both. Publish existing local edits first.

Select another instance and choose its **Reusable definition**, apply overrides, then publish the app. Existing local properties/bindings/children remain independent. **Reset properties and JSX** clears local presentation/layout defaults to restore inheritance; bindings stay explicit. A blank **Release pin** follows the current release (or an inherited variant pin); a number pins a retained version.

Under **Reusable app components**, choose a definition and edit **Definition JSON**. Keep its ID/current version and publish: the server increments the version and retains five releases. Existing latest-version instances must remain valid. Before an incompatible base/schema change, pin affected instances to a compatible release. A used retained version cannot be removed. Discard/download controls preserve a conflicted draft. Definition source drafts do not yet persist across reloads.

```json
{
  "schemaVersion": 1,
  "kind": "mindspace-app-component",
  "id": "summary",
  "name": "Summary metric",
  "version": 1,
  "disabled": false,
  "definition": {
    "base": "ui.metric",
    "props": { "label": "Total", "value": 0, "unit": "records" }
  },
  "previous": []
}
```

An instance uses `{"id":"count","component":"preset:summary","bindings":{"value":{"query":"all","field":"count"}}}`. Use `get_app_component_catalog` / `read_app_composition` to obtain the supported binding/catalog schemas for your current app. Definitions may also carry a compatible native `recordLayout` or declarative `presentation`; replacing JSX and native record layouts are mutually exclusive. Queries/actions/state/edit-form targets referenced by defaults or JSX must be declared in the host app. Definitions never add data access or writes implicitly.

MCP sequence:

1. Read the app and current file revisions; call `list_app_component_definitions` for identities/releases/dependencies/errors.
2. Call `promote_app_component_instance` with node ID, unused definition ID/path/name and `app_revision`, or `prepare_app_component_definition` with `component_json`, `app_revision` and an existing file's `expected_revision`.
3. Submit **all** returned operations in one `submit_vault_command` with a stable key. On an interrupted response, retry the exact key/payload; undo with `undo_vault_command`.

Used-definition updates also include an unchanged root-app write as an atomic revision guard. Open forms detect this revision change. If a definition changes while inputs are dirty, the previous controls/actions remain on screen and saving is blocked until the draft is resolved.

Native presets extend existing app composition. The separate `library:id` JSX component library, Markdown, canvas and native databases remain available. Full executable JSX, visual slot authoring, repeated row trees, multi-launcher embedding and durable definition drafts remain future plan items.
