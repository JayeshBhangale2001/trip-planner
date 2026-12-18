# Databases, workspaces and inline calculations

A **vault is a workspace**. Notes, database files, attachments, related records, and saved views belong to that vault. Switch or create vaults using the vault name and **Manage vaults** (on a phone: vault name → **Manage workspaces**). The existing server authorization applies. This release adds no collaboration, public sharing, or cross-vault relations.

## Create and use a database

On desktop use **New database** in the ribbon or command palette. On mobile use **+ → New database**. In a visual page, `/database` creates a database and a page link; `/linked database` embeds an existing database. The portable embed syntax is `![[Trips.database.json]]`. Embedded and full-page views edit the same data; saved views are shared by those instances.

Each database is a versioned `*.database.json` file. Records and typed properties are stored there; **Open page** creates a separate Markdown page for the record's body. Renaming a record changes its title property, not the page filename. Deleting a record does not delete its page. JSON is the canonical source of database properties; those properties are not mirrored into page YAML. Databases use the normal vault file APIs, conflict handling, export ZIP and polling. No backend migration is required. Unsupported versions and malformed data show an error and are not silently rewritten.

Use **+ Property** or a column heading to configure properties:

| Type | Behavior |
| --- | --- |
| Title, text | One required title property; ordinary text |
| Number | Finite numbers, including decimals; empty stays empty |
| Select, status, multi-select | Configured options; multi-select stores a list |
| Date, checkbox | ISO dates and true/false |
| URL, email, phone | Text values, without automatic external navigation |
| Files | Comma-separated existing vault attachment paths; gallery uses the first available image as its cover |
| Relation | Choose a database in this vault and select multiple records |
| Rollup | Choose a relation, related property and count/sum/average/min/max/show calculation |
| Formula | Calculated from other properties, with dependency and cycle errors shown per cell |
| Created, updated, ID | Read-only record metadata |

Property types are fixed after creation to protect existing values. Create a replacement property to change type. Removing a property keeps its stored values in the JSON for recovery but removes it from visible schema; calculations referencing it report an error. Formula references use names, so update formulas when renaming properties. Relation IDs remain stable when record titles change. Relations are directional; this release does not create automatic reciprocal relation properties. Deleted/missing related records are omitted from rollups.

**New record** optionally applies a saved template. Open a record to save its values and a Markdown body as a template. The template body is captured on the new record and used when its page is first created. Duplicate record copies values, with a new ID and independent page. Board cards support mouse drag between groups; the record's group property is also editable with touch/keyboard in its record dialog.

## Saved views

Use **+ Add view** for independent table, board, list, gallery, calendar, timeline and bar-chart layouts. **View settings** saves the name, layout, group, date/end-date, chart measure, visible properties, filters and ordered sorts into the database file. The search box saves the view's search text on change/Enter/blur.

- Table: editable cells, horizontal scrolling, record opening, column order, and count/sum footer.
- Board: grouped cards, including configured empty status/select groups.
- List/gallery: record summaries; gallery covers come from the Files property.
- Calendar: Monday-first month grid, month navigation, and undated records listed separately.
- Timeline: bars spanning start/end dates, plus undated records. It is a visualization, not a drag-to-reschedule editor.
- Chart: record count or numeric sum by group, including negative values as labeled magnitudes.

Filters combine with all (AND) or any (OR); supported comparisons are contains, equals, not equals, greater/after, less/before, empty and not empty. Numeric cells use numeric comparisons; dates use ISO ordering. Sorts are applied in listed priority, with stable ordering for ties. Errors do not satisfy filters. Saved filter groups add one bounded level of compounding: up to 10 groups per view with up to 20 filters each, every group matching all (AND) or any (OR) internally, and every group must match in addition to the flat filters above. There is no arbitrary nested filter tree beyond that one level. Conditional formatting rules can also be saved per view (in **View settings**): each rule targets a cell or the whole row, reuses the same operators, and paints a bounded gray/blue/green/red tone with optional bold — the last matching tone wins in table and Community grid views. Configurable summaries can also be saved per view (count, sum, average, min, max in **View settings**): they are computed over the records visible in that view, numeric aggregates ignore empty, text and error cells and show no value when no numeric values remain, and configured footer values replace the default count/sum footer for that property. Group subtotals can also be saved per view (at most 10, same aggregates): they are computed per group of the view's Group property over the visible records and shown on board columns, with the same numeric-only and no-value-when-empty semantics as summaries.

CSV export includes visible records and all schema columns, with computed results; text that could execute as a spreadsheet formula — including after leading whitespace — is prefixed with an apostrophe, and error cells export their `#ERROR:` text rather than a value. Validated CSV import (4 MB maximum) accepts a UTF-8 BOM, LF or CRLF endings and RFC-style quoted fields; characters after a closing quote, an unclosed quote, an empty or duplicate header, and a row with more values than headers are rejected, while a shorter row pads its missing trailing cells as empty. Headers match exact property names, unknown columns are created as text, calculated and system columns (`formula`, `rollup`, `created`, `updated`, `id`) are ignored rather than overwritten, and editable fields parse by type, including required/maxLength rules. Import runs on a validated clone first, so a rejected file adds no rows and no columns. Relation imports require existing record IDs (comma separated inside the quoted cell); CSV is a value exchange format, not a lossless backup of schema/views/templates, and exported computed values do not round-trip as formulas. Use the vault ZIP for a full backup. **Copy selected** is the only supported clipboard path into a database: it writes tab-separated display values for the marked visible records (tabs, carriage returns and newlines inside a cell flatten to spaces) and never saves the database; there is no paste/import-from-clipboard path.

Licence boundary, exactly: the grid is AG Grid Community 35 (`ag-grid-community` only — a unit test fails if any `enterprise` dependency or import appears), client-side virtualized over the shared engine. AG Grid Enterprise features — pivot tables/grids, server-side row models, Excel (`.xlsx`) export and integrated AG Charts — are not licensed, imported or labelled as available. The first-party alternatives are the built-in summaries/group subtotals over visible rows, the Mindspace chart view, and CSV exchange above; no custom pivot/Excel replacement is shipped, so nothing is represented as a measured or drop-in Enterprise equivalent. Full table: [GRID-CAPABILITIES.md](connected-documents/GRID-CAPABILITIES.md).

## Formula language

The same bounded interpreter powers database formulas and inline calculations. It never evaluates JavaScript, accesses the DOM, performs network requests, or reads another vault.

```
prop("Price") * prop("Quantity")
if(prop("Done"), "Complete", "Pending")
round(prop("Total") * 1.18, 2)
dateBetween(prop("Due"), today(), "days")
join(map(prop("Tags"), upper(current)), ", ")
```

Arithmetic: `+ - * / % ^`, parentheses, comparison `== != < <= > >=`, booleans `true false`, `null`, negation `!` / `not`, logical `and` / `or` / `&&` / `||`, conditional `condition ? yes : no`. AND/OR bind more weakly than comparisons and arithmetic; `if`, `ifs`, ternary and logical operators short-circuit. Function and keyword names are case sensitive. Strings may use single or double quotes; lists use `[1, 2, 3]`. References always use `prop("Field name")`. A formula may start with `=`.

Supported functions:

- Conditions/conversion: `if`, `ifs`, `not`, `empty`, `format`, `toNumber`.
- Numbers: `sum`, `mean`/`average`, `min`, `max`, `abs`, `ceil`, `floor`, `sqrt`, `pow`, `round(value, optionalDigits)`.
- Text: `concat`, `lower`, `upper`, `trim`, `length`, `contains`, `startsWith`, `endsWith`, `substring`/`slice`, literal `replace`/`replaceAll`, `split`, `join`.
- Lists: `list`, `unique`, `first`, `last`, `at`, `reverse`, `flat`, `sort`, `map(list, expression)`, `filter`, `find`, `some`, `every`. Inside list expressions, `current` and `index` refer to the current item/index. Nested expressions restore the enclosing binding.
- Dates: `now`, `today`, `parseDate`, `timestamp`, `fromTimestamp`, `year`, `month`, `day`, `date`, `formatDate`, `dateAdd`, `dateSubtract`, `dateBetween`. Date calculations use UTC. `month` returns 1–12; `day` returns Sunday=0 through Saturday=6. Date units: milliseconds, seconds, minutes, hours, days, weeks, months, years (months/years apply to add/subtract/between). `formatDate` supports `YYYY MM DD HH mm` tokens.

Limits: 4000 characters, 512 tokens, 40 expression/dependency levels, 1024 evaluation steps and a 100,000-character result. Inline field dependency limit is 30. Invalid syntax, division by zero, missing properties, invalid dates and cycles produce readable errors. `now()`/`today()` recalculate when the document/view recalculates; there is no background clock scheduler. Month arithmetic follows UTC JavaScript date rollover; dateBetween months/years compares calendar month/year components rather than fractional durations.

This is a documented formula subset, **not Notion Formula 2.0 compatibility**. Notion's method chaining, rich-person objects and every Notion function are not supported. Use functions such as `map(list, expression)` rather than `.map(...)`.

## Custom inline fields

Keep simple values or calculations directly in a Markdown page:

```
Price:: 25
Quantity:: 2
Total:: = prop("Price") * prop("Quantity")

Your total is {{= prop("Total") }}.
Tax included: {{= round(prop("Total") * 1.18, 2) }}
```

`/custom inline fields` inserts this pattern; `/inline calculation` inserts a calculated expression. Fields may also come from existing YAML frontmatter. Inline fields override YAML fields with the same name; later field lines override earlier ones. Values accept JSON strings/numbers/booleans/null/lists or ordinary unquoted text. Field names support letters, numbers, spaces, underscores and hyphens. Field definitions are top-level lines outside code fences/comments. Inline formulas render in Reading and Visual mode; double-click a formula atom to edit its source, or use Source mode. Editing source field lines updates visual formula atoms. The original expressions, not their results, remain in Markdown. Code examples stay literal. Inline calculations reference fields in the same page; there is no query engine over arbitrary notes.

## Limits and verification

The editor and responsive views are shared by web and Capacitor, including wide WebViews that use the mobile shell. Databases are kept in memory with the existing vault snapshot. Both grid engines virtualize rows: the Community grid virtualizes its own rows, and the document table mounts only a bounded window of preview rows (editors are created on demand in the active cell, rich document/button/relation content mounts in the record detail), which keeps the mounted DOM bounded at 10,000 rows in browser tests (100,000-row window/selection math is unit-tested; a full 100k browser render is not claimed). Spacer heights use per-row/density estimates, so wrapped rows can make the scrollbar approximate. Whole-file optimistic revision checks protect writes; conflict resolution is manual. Workspaces must save or resolve drafts before switching, and local folder history distinguishes folders with the same name.

No collaboration, public permissions, automations, forms, Notion API/importer, linked external data sources, or complete Notion product parity is claimed. Native interaction checks still require a real Android device or suitable emulator; browser simulations and a compiled APK are not device verification.

### Verification for this change

- 260 unit tests pass, including the expression interpreter, database schema/calculation/CSV/view logic, Markdown preservation and inline fields.
- 14 backend tests pass, including database deep-link delivery.
- The complete 31-test Playwright suite covers existing features plus desktop/360×800 database CRUD, all seven view layouts, formulas, relations, rollups, templates, CSV, record pages, embedded editing, failure/retry, read-only/invalid files, mobile workspace creation and draft-safe switching. Browser simulation also checks wide Capacitor layout from the parent editor work.
- Production build, Capacitor sync and a local debug APK build pass. Native-device interactions remain unverified as described above.
- Screenshots: [desktop database](screenshots/databases-desktop.png), [phone database](screenshots/databases-mobile.png). All screenshot data is synthetic.
