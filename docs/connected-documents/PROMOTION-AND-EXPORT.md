# Markdown promotion, recovery and portable export

Markdown pages are themselves interactive: a Markdown note edits directly in place in Visual (live block) and Source modes, with no separate copy step. Promotion into a standalone `.mindpage.json` remains an explicit operation for app composition and portable export; there is no automatic conversion or dual writing.

Promotion runs through MCP/API (`preview_markdown_promotion`, then `promote_markdown_page`): the preview returns the outline and conversion notices, and the caller picks the destination explicitly. The current editor flushes before preview; failed source drafts must be recovered first. Server promotion checks the preview's source revision and creates the destination only if it does not exist. A changed source requires another preview. Existing destinations, including unrelated pages, are never overwritten. The preview is tied to the active vault context, including local folders with the same name.

Supported conversion includes headings, rich marks, links/Obsidian aliases, lists/tasks, Markdown tables, attachments, blockquotes and callouts/collapsible callouts. Native toggles retain their initial fold state and render nested content; task labels omit source checkbox markers. Table cells wrap, retain supported alignment and can be resized in native Edit mode. Relative links are resolved against the original source folder/vault listing. Mixed inline attachments become links. Unsupported HTML, details and extensions remain recoverable as literal/source blocks with notices. A Mermaid or Excalidraw fence becomes a native diagram block. Mermaid is drawn with the strict renderer; a scene that does not parse keeps its source visible. Excalidraw renders only when the fence is a scene with `type: "excalidraw"` and an `elements` array; other text stays editable and is not drawn. Diagram source is limited to 100,000 characters. The preview lists each block beside the source it came from. Portable Markdown exports the fence again; the live preview stays in the native page. Unsafe URLs stay inert text. Frontmatter uses Mindspace's existing scalar/list subset; the exact original YAML remains in recovery source.

Every promoted page retains `provenance: {format:"markdown", path, source, revision?}`. This is an original snapshot, not a live synchronization link. **Download original Markdown** recovers the exact bytes represented by the source string, even if the original note has since been removed. Returning to the untouched original note is the simplest reversal; restoring a recovered download to a file is a separate explicit operation. No revert silently overwrites current work.

If a creation response is interrupted, read the destination back and verify its identity and original-source snapshot before adopting it; the existing copy can be opened without a second write. An unrelated target is rejected and kept intact. Source and destination permission checks still use the approved vault/user.

## Portable files

**Export Markdown** now serializes rich marks, code, lists and tables. **Export portable bundle** downloads a ZIP containing:

- `page.md`: readable Markdown with calculated snapshots and labelled interactive placeholders.
- `page.html`: standalone, escaped HTML; imported scripts, inline handlers and active URL protocols do not execute.
- `page.mindpage.json`: the authoritative native definition, including actions, components, stable atom/block IDs, trash and original-source recovery.
- `manifest.json`: typed stored properties, attachment references and notices about flattened layouts, snapshots and interactive features.

Attachments are referenced by vault-relative path; their bytes are not included in this page bundle. Use the existing full-vault export to carry attachments. HTML preserves table spans; plain Markdown flattens unsupported merged-cell/layout metadata and reports the limitation. Inline formulas become inert code markers, inline buttons become labelled placeholders, and controls/database/component/map/chart/form definitions remain in native JSON. These portable files do not claim a lossless interactive Markdown round-trip.

## MCP and runtime

`preview_markdown_promotion` returns the source revision, a new document identity, destination suggestion and conversion report without writing. `promote_markdown_page` requires that revision/identity and an explicit destination. `read_document_original_source` reads recovery data without a write. `export_document_bundle` returns the same portable outputs/manifest as the UI. Existing `export_document_markdown` now preserves rich text/table structure. Actual MCP discovery contains 100 tools.

UI and server use the same Marked lexer/conversion/export modules. The .NET host runs these within its existing no-CLR/no-I/O Jint bounds, with source size, token/node and nesting checks. The bundled Marked dependency's licence is retained in `docs/third-party/MARKED-LICENSE.txt`. Promotion is limited to 200,000 source characters and the native document's existing size/block limits.

Local memory vaults use atomic in-memory create-only insertion. Local filesystem promotion uses a browser file lock and an existence check; browsers without file locks reject this operation. External desktop editors do not participate in browser locks, so filesystem creation cannot promise cross-process transactions. Server copies use the vault's unique-path/create-only contract. Multi-file transactional batches and durable retry receipts remain M5, not an implicit promise of promotion.

## Android file hand-off

Installed Android builds use the existing native `PageTools` bridge for portable ZIPs, original Markdown, draft JSON and CSV exports; the browser retains normal downloads. Android opens its export/share sheet with a read-only URI to an app-cache copy. Each hand-off has a unique file location, so a later export cannot replace an already shared URI. Files are limited to 16 MB on Android to bound bridge memory; use the website for larger vault backups. Errors remain visible and never alter the source. Bridge-payload tests verify binary/Unicode integrity and failures; APK CI compiles the native implementation. Physical-device export-sheet interaction remains a device-level check, separate from viewport/browser tests.
