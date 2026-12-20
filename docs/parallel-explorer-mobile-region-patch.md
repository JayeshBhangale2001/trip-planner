# Explorer / mobile-shell region patch — for conflict_fixer (integrator-owned, do not merge standalone)

Branch: `feat/parallel-explorer-mobile`
Base: `ec2e96cbcfae80015c6f7ad659690305a48c3cf1` (PR #117 merge)
Head before this doc: `5ccd63b1d10bf117405150b5898d8c20ae76e6d1`
Status: pushed to origin. No PR opened, nothing merged. Apply in governing
order Slice2 -> Slice4 -> Slice3 -> Slice5; this patch set lands with the
Slice 3 shell integration (workspace S-03 region overlaps Slice 3).

## Files

1. `web/mindspace-ui/src/app/mindspace/explorer.component.ts` (+24/-7 approx)
2. `web/mindspace-ui/src/app/mindspace/mobile-shell.component.ts` (+7/-2 approx)
3. `web/mindspace-ui/src/app/mindspace/workspace.component.ts` (+17, REGION PATCH)
4. `web/mindspace-ui/e2e/explorer-mobile.spec.ts` (new, 3 tests)

No global SCSS touched (mindspace.scss / notion.scss / mobile.scss unchanged).
No lib/, editor, database-view, search or sign-in files touched.

## Patches

### Explorer (S-06, G-08)
- Import `newDatabase, serializeDatabase` from `./lib/database`.
- Top New menu: `New database` button (`data-testid="new-database"`) after New folder.
- Folder context menu: `New database` (`data-testid="new-database-folder"`).
- `creating` kind union `file | folder | database`; `startCreate` same union.
- Create-form placeholders: Folder name / Database name / Note name (both root and in-folder forms).
- `commitCreate` database branch: strip trailing `.database.json` / `.database` / `.json`
  (case-insensitive), default `Untitled database`, path `parent>/<base>.database.json`, `vault.createFile(file, serializeDatabase(newDatabase(base)))`,
  then `opened.emit(file)`. Existing file/folder behaviour unchanged.
- Rows already used `displayPageName` and `[class.active]`; unchanged.

### Workspace board tab strip (S-03) — REGION PATCH, reconcile with Slice 3
- In board header `.notion-top` after `.board-title`: `@if (panes().length)` renders
  `data-testid="board-tabbar"` (.tabbar, role=tablist, NO single-tab class so one tab
  still shows) iterating panes/tabs; each `.tab` button (role=tab, .active when
  `tab.id === pane.activeId`, title = file path or tabTitle) clicks
  `showBoardTab(pane.id, tab.id)`.
- New `showBoardTab(paneId, tabId)`: `board.set(null)` then `activateTab(...)`.
  (`activateTab` alone does not clear board; `openFile` sets board null, hence the wrapper.)
- Reuses existing global `.tabbar/.tab` styles; document panes stay mounted/hidden under board.
- Slice 3 also touches tab-bar visibility: fixer must reconcile, not double-apply.
  If Slice 3 ships its own board tab affordance, drop this hunk and keep behaviour equivalent.

### Mobile drawer (G-08/S-06 mobile side)
- Drawer Pages rows: folders render arrow + folder name; files render `label(node.path)`
  (human name, no .md/.database.json extension).
- Current page row: `[class.active]="row.node.path === path()"` + `aria-current="page"` when active.
- `nodeMenu` sheet header uses same rule: folder name or `label(node.path)`.
- Component-scoped style added in mobile-shell: `:host .tree-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }`
  (no global `.tree-item.active` existed; global SCSS is integrator-owned — fixer may move this rule to mobile.scss instead).
- Bottom-nav logic unchanged: hidden on app pages / while editing (existing N6 rule in code).

## Test evidence (local only, dedicated computer parallel-explorer-mobile, NOT CI)
- `npm ci` ok. `npm test`: 71 files, 986 passed.
- `npm run build`: success (pre-existing CommonJS warnings only).
- `npx playwright test e2e/explorer-mobile.spec.ts`: 3/3 passed.
- `npx playwright test e2e/mobile.spec.ts e2e/inbox.spec.ts`: 6/6 passed.
- Caveat: Playwright default ng-serve webServer path timed out in helper setup
  (`Your personal hub` heading / Cannot GET /v/...) on this fresh computer —
  the existing inbox.spec fails identically there, so it is environment, not this patch.
  Passing runs reused a production-dist static server on 4321 with /v/ fallback
  (same approach as scripts/serve-production.mjs). Integrator should re-run the
  spec in the normal combined gate.

## Assumptions / remaining for fixer
- Apply explorer+mobile hunks directly; workspace hunk per reconciliation note above.
- Optional: move `.tree-item.active` rule to mobile.scss and drop component styles array.
- No PR opened by this worker; Main owns sequential green-head merges.
