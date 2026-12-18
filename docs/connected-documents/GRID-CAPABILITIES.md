# Database grid capabilities

The canonical file remains version-1 `.database.json`. AG Grid Community 35 is a lazy-loaded adapter, not a replacement database or a purchased Enterprise licence. Small views use document tables; views over 500 visible rows default to Community unless an engine preference is saved.

| Feature | Delivered behaviour |
|---|---|
| Column sizing | Pointer/touch separator, keyboard arrows, auto-fit and saved widths; Community native handles. |
| Wrapping | Wrapped headers and content, automatic heights, multiline text editing; per-row height overrides/reset. |
| Ordering/pinning/hiding | Stable column IDs; shared saved layouts in Edit, personal device layouts in Read. |
| Sorting/filtering | Existing shared view engine: flat AND/OR filters plus saved one-level filter groups (each group AND/OR internally, all groups must match), multiple sorts in listed priority. Community header menus also support local interactive sorting/filtering; those transient header filters are not saved as database view rules. |
| Conditional formatting | Saved per view (cell or whole-row rules, shared operators, bounded gray/blue/green/red tones, optional bold; last matching tone wins) in both the document table and the Community grid. Cell rules win over row rules for that cell. |
| Summaries | Saved per view (count, sum, average, min, max per property), computed over visible rows through the shared evaluator; error/non-numeric cells are ignored and empty numeric aggregates show no value. Configured values appear in the view controls and replace the default table footer for that property. |
| Views | Table, board, list, gallery, calendar, timeline, chart and form. |
| Calculations | Existing bounded formulas, relations and rollups; document/row/table contexts. No arbitrary JavaScript evaluation. |
| Rich content | Document columns open native pages in record details. Button columns call declared actions. Complex cells use previews instead of mounting every editor in a large grid. |
| Exchange | Existing validated CSV import/export. |
| Recovery | Failed writes preserve drafts; records moved to trash can be restored; native document actions carry retry keys. |
| Virtualization | Community row virtualization; 10,000-record browser fixture checks mounted row count and access to the last row. Automatic heights reduce column virtualization; use compact/no-wrap for very wide datasets. |
| Selection and copy | Native table: keyboard arrows and a 36px checkbox mark visible rows. Community grid: multi-row checkboxes. Copy writes tab-separated visible values to the clipboard and does not save the database. Range selection, fill handles, pivoting, grouping, server-side row models and Excel export are not enabled. |
| Enterprise-only | Pivoting, advanced grouping/server-side row models, integrated charting and advanced Excel features have not been licensed or represented as Community features. The first-party chart/board views are separate Mindspace implementations. |

All AG Grid APIs are not exposed as product settings. See the official [feature comparison](https://www.ag-grid.com/react-data-grid/community-vs-enterprise/). No new paid service or licence is required by this implementation.

## Bulk edit selected records

In an editable server database, select records in the document table or Community grid, then open **Bulk edit selected records**. Choose up to 10 properties (add rows with **Add another property**), enter a value for each, and preview. Review the changed count and named before/after samples per property before applying. Preview writes nothing. The selection is restricted to the currently visible records; changing the selection/source requires another preview before the first apply.

Numbers retain numeric types, checkboxes require true/false (yes/no and 1/0 are also accepted), dates use ISO format, and select/status values must already be configured options. Multi-select values are comma separated. Empty clears text/select/date or produces null for a number; an empty name is rejected. Use false to clear a checkbox. This slice excludes relations, attachments, rich cells, buttons, formulas, rollups and system fields. Limits: 500 selected IDs, 10 properties per bulk edit, 10,000 value characters, 2,000,000 source characters. Local-folder vaults keep their existing editors.

The whole update is one revision-checked vault command. Failed requests retain inputs. After an interrupted response, **Retry same bulk edit** reuses the exact operation/key, so an already committed update is not applied twice. **Undo last bulk edit** succeeds only while the receipt's revisions still match. After undo, **Redo bulk edit** re-applies the frozen update as a fresh revision-checked command only while the database still exactly matches its pre-bulk text; if it changed since undo, redo is refused and a new preview is required. A successful redo restores an undoable receipt, so apply → undo → redo → undo cycles work. Receipts also remain available in Manage vaults under the existing retention policy (30 days, 100 per actor/vault). There is no new database format or automatic migration.

MCP clients call `preview_database_bulk_edit(path, row_ids, property_id, value, vault)`, inspect `changed`, `samples` and `operations`, then pass those frozen operations as `operations_json` to `submit_vault_command` with a stable key. Retain both for retry; do not recreate the timestamped preview for the same key. An empty operations array means no change and must not be submitted. Use `undo_vault_command` for reversal. Read access permits preview; writing still requires the writer grant.
