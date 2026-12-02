# Mindspace component platform — foundation

React components are an additive native content type. Markdown, JSON Canvas, databases and native pages remain supported; nothing is automatically migrated. The Angular shell hosts React surfaces and can continue doing so.

## What this release does

- Vault-local reusable `.component.json` definitions, separate from `.component-instance.json` instances.
- The same trusted React built-ins render both existing page-local templates and reusable library instances.
- Editable declarative JSX, typed properties, preview, explicit publication, five retained version snapshots, version pins, disable/recovery and three starter templates.
- One host in native-page blocks, Markdown reading/live-editor embeds and ordinary canvas file cards.
- Explicit bindings to native-page properties and formulas. Buttons invoke the selected page's existing named actions, with revisions, permission checks and receipt-based replay. Rendering and publishing do not execute actions.
- Matching HTTP/MCP validation and publishing. Existing file/command tools handle moving, exporting and recoverable deletion.

This is the foundation, not the full custom React runtime. Author source currently accepts the documented built-in JSX tags and bounded formula expressions. React hooks, imports, arbitrary JavaScript, nested custom tags, database-query hooks and third-party component packages are subsequent slices. The product plan treats those as platform features, not a shell migration.

## Create and reuse

Desktop: choose **New React component** in the Pages toolbar or the command palette. Phone/APK: **New → New React component**. A component file opens in its editor. Choose a starter, edit JSX/property schema and **Publish new version**. Publication is explicit; an invalid or failed draft remains editable.

Choose **Create instance** to make a separate instance file. In Edit mode choose its definition, context page, version and property values/bindings, then **Save instance**. The definition is shared; instance settings are independent. Reusing the same instance file intentionally shares its settings.

Insert an instance with:

- Markdown: `![[Components/Instance.component-instance.json]]` on its own line. Reading and the live editor both mount the component; source remains ordinary Markdown.
- Native page: insert a **React component** block, open its settings, choose **Library instance**. Existing page-local components still work. Select **Edit component instance** to configure it.
- Canvas: add the instance file as a file card. Drag/resize/pan still use the canvas controls. Component buttons receive their clicks; Space/middle drag remain pan gestures. Detailed hosts unmount at low zoom rather than running every component in the overview.

A definition is referenced by its stable `id`, so moving its file does not break instances. Typed moves update instance `context` paths and native `instancePath` references; existing Markdown/canvas move handlers update their file references. Duplicate definition identities are reported and made unavailable, never resolved arbitrarily. Move files through Mindspace's file tools to retain path references.

## Definition format

```json
{
  "schemaVersion": 1,
  "kind": "mindspace-component",
  "id": "generate-a-unique-id",
  "name": "Progress card",
  "runtime": "declarative-react-1",
  "version": 1,
  "source": "<Card><Heading>{prop(\"Title\")}</Heading><Value property=\"Value\"/><Button action=\"increment\">Add one</Button></Card>",
  "properties": [
    {"name": "Title", "type": "text", "default": "Progress"},
    {"name": "Value", "type": "number", "default": 0}
  ],
  "fallback": "Component unavailable",
  "disabled": false,
  "previous": []
}
```

The 17 built-ins are Card, Heading, Text, Badge, Button, Image, Stack, Columns, Value, Divider, Link, CardHeader, CardTitle, CardDescription, CardContent, Alert and Skeleton. Button supports validated `variant` (default, secondary, outline, ghost, destructive, link) and `size` (default, sm, lg). `prop("Name")` and `<Value property="Name"/>` read typed values. The library host exposes declared properties only. Source cannot import modules, register event code, access the DOM/token or execute JavaScript. Internal links open through workspace navigation; supported literal image URLs/vault assets use the asset resolver.

Properties currently support text, number and checkbox values with matching typed defaults. Rename/type changes may invalidate unpinned instances; they show a hint and keep their settings. Pin an available old version or update settings explicitly. Visual schema authoring, richer input types and schema-evolution diagnostics are queued in the next slice.

Updating through the studio or `write_component_file` preserves identity, increments the published version and retains the preceding source **and property schema**. Five snapshots are retained. Pins outside that window display an unavailable-version hint rather than silently following latest. Full vault exports retain the authoritative files; retain an export before retiring older published sources. **Restore published source** copies an old snapshot into a draft; publishing it creates a new version rather than rewriting history.

## Instance and context

```json
{
  "schemaVersion": 1,
  "kind": "mindspace-component-instance",
  "id": "another-unique-id",
  "definition": "generate-a-unique-id",
  "componentVersion": 1,
  "props": {"Title": "Completed sessions"},
  "bindings": {"Value": "Count"},
  "context": "Gym/Progress.mindpage.json",
  "disabled": false
}
```

Omit `componentVersion` to follow latest. Bindings map component property names to the chosen native page's properties/calculated fields. Page changes refresh all mounted instances without writing the definition, instance, Markdown or canvas. A missing/type-mismatched binding displays a hint, preserves source and never coerces data silently.

A native-page embed supplies its own page as a default context when the instance does not specify one. Explicit context selection is required to validate saved bindings. Direct Markdown-frontmatter and database-query bindings are next SDK work; a Markdown or canvas host can already interact with a selected native context page.

`Button action="increment"` resolves an existing action named `increment` in that page. Only a click can invoke it. The action can update the page or its explicitly bound database through the existing native action service. The server uses the same engine as `run_document_action`, checks revisions and returns existing receipts before replaying an interrupted response. Reader/vault permissions still apply. Trash confirmation remains on the source page in this slice. Multi-file SDK actions will use the transactional command service; this foundation retains the existing single-file action contract.

## Failure recovery and limits

- Bad source/bindings, disabled components and missing versions show inline fallbacks; they do not replace stored files or crash the enclosing page.
- Publication is revision checked and create-only for new files. If another writer changes the definition, the draft remains intact. Discard loads the cached latest source after synchronization; publication never silently overwrites that writer.
- Drafts survive closing/reopening a file **in the same active workspace session**, and can be downloaded. Leaving/signing out with an active dirty editor is blocked until it is published/saved or discarded. Drafts are not durable across process/browser restarts; durable per-account offline drafts remain separate work.
- A recovered draft opens its recovery editor even if the file reopened in Read, so it can be published, downloaded or discarded. Embedded instances always render published settings.
- A versioned file is limited to 750,000 characters; each JSX source to 100,000 characters/2,000 nodes/depth 12; 50 properties; five history entries. A registry is bounded to 100 definition files/4,000,000 characters (server metadata also enforces 4 MB). Existing formula/runtime budgets still apply.
- Local-folder publishing uses the same schema and browser file APIs; server publishing additionally enforces database revisions. External editors are not locked by browser APIs. Uploaded ZIPs remain read-only.
- Portable Markdown/HTML exports are not executable-component bundles. Preserve component/instance files with a full vault export. Existing original-source recovery and native exports remain supported.

## MCP / HTTP

`inspect_component_catalog` describes tags, runtime boundaries and an example definition. Generate a unique identity before creating a copy.

- `list_component_library(vault)`: definitions, paths, available versions and recoverable validation errors.
- `read_component_file(path, vault)`: source and optimistic file revision.
- `write_component_file(path, component_json, expected_revision?, vault)`: create-only if revision is omitted; otherwise validated publication or instance update. Definition identity/history is server controlled.

Use `run_document_action` for explicit actions, and existing file/command tools for move, export, recoverable trash and restore. Component metadata does not grant access beyond the authenticated account/vault.

The web/APK uses `GET /api/components`, `POST /api/components/write`, and `POST /api/components/action`. The action endpoint delegates to the existing native action implementation. The catalog now exposes 131 tools; UI/MCP share the generated pure TypeScript engine.

## Visual JSX properties and shared catalogue

The studio's **Component palette and visual properties** panel inserts examples from the same catalogue used by MCP. Select a JSX element to change its supported properties, including button variant/size, badge tone, links, images, declared property names and context action IDs. Only the selected opening tag changes; children, formula text and surrounding source remain intact. Raw invalid JSX stays in the draft and disables visual editing until corrected. Insertion/editing never executes an action or publishes automatically.

`inspect_component_catalog` now returns `choices` and insertion `example` metadata from the shared TypeScript engine rather than a second handwritten C# list. Existing property schemas and the declarative runtime remain supported.

`prepare_component_template_edit(source, element, property, value?)` is read-only. `element` is the zero-based opening-tag order; `value: null` removes an attribute. It returns `{source}` after using the same bounded parser and edit helper as the studio. Read the component, replace its source in the definition, then publish through `write_component_file` with the expected revision. No imports, event code, arbitrary CSS or full React JavaScript are enabled by this tool.
