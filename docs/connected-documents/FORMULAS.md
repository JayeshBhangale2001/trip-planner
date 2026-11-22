# Formula authoring and inspection

Native pages keep the existing bounded Mindspace formula language. This is an expression interpreter, not JavaScript. Use `prop("Price")`, `prop("places.Count")`, `sum(prop("places.cost"))` or `prop("Row.cost")` in the appropriate scope. Named page formulas can reference other named formulas. Database formula columns reference column display names; page bindings and row filters also support stable column IDs.

Formula fields in native block settings offer property/function suggestions. Type a partial name or `prop("`, use Ctrl/Command+Space to show suggestions, arrow keys to choose and Tab to insert. A preview uses the actual evaluator, showing the type/value or a readable error with a character position. Row-filter previews use the first source row; form inputs may require runtime values and therefore cannot always be previewed before filling a form.

**Formula dependencies** opens a searchable inspector in Read or Edit on desktop/mobile. It shows references, consumers, missing fields, cycle paths, a plain-language explanation and current typed results. Follow a reference to inspect it. Open source scrolls to the block and moves keyboard focus there, or opens the database and focuses the referenced column header. Database previews use the first row, not an inferred guarantee about every record. Static analysis visits every branch, including branches the evaluator short-circuits. Computed property names are explicitly flagged as dynamic; the inspector does not pretend to know every runtime dependency. Graphs are bounded to 5,000 nodes and 1,000,000 expression characters; the existing per-expression budgets still apply.

Component templates are part of the same graph. The inspector reads the version a block actually runs: the current source, or a pinned previous version. Other versions stay in the list as inactive and do not become dependencies. A `{prop("Name")}` or `Value` that matches a page property or an instance property is a stored property. A name with no stored field is a missing runtime input. Instance properties are nearest and can shadow a page property of the same name.

Each expression has a subscription identity made from its sorted dependency IDs. A mounted page recomputes a result when that identity changes, when a stored input value changes, or when a bound file's text changes. A formula that only uses `now()` or `today()` also refreshes on the UTC minute, and that refresh still does not write. An unrelated vault file does not rebuild database calculations or replace an unaffected formula result. The durable vault index in M4 is the later place those identities are stored across restarts; this page uses them while the document is open.

## Inline values and actions

In Edit, expand **Inline formula / button** under a rich-text block. Insert a formula at the current text selection or select an existing page action to insert a button. Atoms retain IDs in authoritative native JSON and undo history. Values update with page controls and named formulas; they never write on render. Formula errors remain visible without replacing source expressions.

Inline buttons invoke the same defined action engine as ordinary buttons. They work in Read when the vault is writable; busy/read-only/disabled actions cannot execute. Form-bound actions must be submitted through their forms. Missing actions remain disabled. Trash operations ask for confirmation and retain recoverable trash. Inline controls never execute imported JavaScript or HTML event handlers. Markdown export includes `{{= expression }}` and labelled action placeholders; full native JSON/vault export preserves their definitions. Portable Markdown round-trip is a later M3 task.

## Clock policy

Native page/database/inline/component calculations use UTC minute snapshots. One app clock refreshes visible calculations after a minute boundary and on tab resume, without autosaving the document. `today()` follows UTC dates. The underlying evaluator still accepts an explicit precise `context.now` for callers requiring one; ordinary Markdown inline-field behavior remains compatible. Actions are explicit requests, not scheduled by clock refresh. This is not an automation scheduler.

## MCP

- `inspect_formula(expression, values_json)` returns syntax position, literal property references, dynamic-reference/function/clock diagnostics and the actual preview.
- `inspect_document_dependencies(path, vault)` returns the source revision and the page/bound-database dependency graph without writing.
- `inspect_database_dependencies(path, vault)` reports database formulas/rollups within the same approved vault, bounded to 50 database files/4 MB.

`write_document` and `edit_document_blocks` accept rich nodes with `type: "inlineFormula"`, `attrs: {id, expression}`, or `type: "inlineButton"`, `attrs: {id, action, label}`. The normal shared schema rejects malformed/duplicate atom IDs within a rich block. Button execution remains a separate `run_document_action` call with expected revisions and an idempotency key. These tools appear in the actual object-schema MCP catalog; reconnect/refresh the ChatGPT app after deployment to load new tools.
