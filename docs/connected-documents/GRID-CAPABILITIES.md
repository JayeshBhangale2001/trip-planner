# Database grid capabilities

The canonical file remains version-1 `.database.json`. AG Grid Community 35 is a lazy-loaded adapter, not a replacement database or a purchased Enterprise licence. Small views use document tables; views over 500 visible rows default to Community unless an engine preference is saved.

| Feature | Delivered behaviour |
|---|---|
| Column sizing | Pointer/touch separator, keyboard arrows, auto-fit and saved widths; Community native handles. |
| Wrapping | Wrapped headers and content, automatic heights, multiline text editing; per-row height overrides/reset. |
| Ordering/pinning/hiding | Stable column IDs; shared saved layouts in Edit, personal device layouts in Read. |
| Sorting/filtering | Existing shared view engine, compound AND/OR, multiple sorts. Community header menus also support local interactive sorting/filtering; those transient header filters are not saved as database view rules. |
| Views | Table, board, list, gallery, calendar, timeline, chart and form. |
| Calculations | Existing bounded formulas, relations and rollups; document/row/table contexts. No arbitrary JavaScript evaluation. |
| Rich content | Document columns open native pages in record details. Button columns call declared actions. Complex cells use previews instead of mounting every editor in a large grid. |
| Exchange | Existing validated CSV import/export. |
| Recovery | Failed writes preserve drafts; records moved to trash can be restored; native document actions carry retry keys. |
| Virtualization | Community row virtualization; 10,000-record browser fixture checks mounted row count and access to the last row. Automatic heights reduce column virtualization; use compact/no-wrap for very wide datasets. |
| Selection and copy | Native table: keyboard arrows and a 36px checkbox mark visible rows. Community grid: multi-row checkboxes. Copy writes tab-separated visible values to the clipboard and does not save the database. Range selection, fill handles, pivoting, grouping, server-side row models and Excel export are not enabled. |
| Enterprise-only | Pivoting, advanced grouping/server-side row models, integrated charting and advanced Excel features have not been licensed or represented as Community features. The first-party chart/board views are separate Mindspace implementations. |

All AG Grid APIs are not exposed as product settings. See the official [feature comparison](https://www.ag-grid.com/react-data-grid/community-vs-enterprise/). No new paid service or licence is required by this implementation.
