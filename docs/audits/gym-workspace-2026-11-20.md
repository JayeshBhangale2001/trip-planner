# Gym workspace audit — 20 November 2026

Audited main `0212872317f64a142abf7cb81021fb3f65531dd1`, then verified this branch's fixes. The owner's 54-file gym workspace was exported read-only through MCP and opened in Chromium at 1440×1000 and 360×800. Editing and error injection used disposable in-memory API fixtures, never production writes. All 54 file routes were opened in both layouts. The private screenshot gallery contains the actual gym data; repository screenshots use synthetic data.

## Confirmed defects and fixes

| ID | Priority | Reproduction / previous behavior | Implemented fix |
|---|---|---|---|
| G01 | High | Open a curated or AI saved map and save/rebuild: its deliberately arranged hierarchy could be replaced by automatic extraction. | Explicit **Rebuild copy** creates a uniquely named sibling and preserves the original. Existing nonlocal or invalid destination files are preserved too. |
| G02 | Medium | Move a saved local map to another folder, then rebuild: output returned to the source note's folder. | **Rebuild map** writes to the map's current path. |
| G03 | High | Rebuild while the server rejects the write or reports a revision conflict: the map still said Saved. | Verify that the write reached the vault; show an inline alert on failure and disable duplicate saves. |
| G04 | High | Edit a database after saving a content map, then click a record node: the source card displayed database JSON. | Resolve current record content by stable row ID, retain the stale-source warning, and render database views normally. |
| G05 | High | Enter a replacement AI key, then choose Remove key: the backend removed the old key and immediately saved the draft. | Removal takes precedence on both client and server. |
| G06 | Medium | Enter an AI key, close the settings panel and reopen: the unsaved key remained in the field. | Clear the draft when closing, including Escape. |
| G07 | Medium | Open the AI settings overlay on mobile: background navigation and the floating create button could still act. | Native modal dialog makes background content inert, traps focus and supplies a backdrop. |
| G08 | Medium | Open AI/settings checkbox controls on mobile: text-input styling made checkboxes oversized or detached from their labels. | Explicit checkbox/radio dimensions and aligned labels. |
| G09 | Medium | Use dark theme and open an AI panel or map content card: undefined theme variables fell back to white background/dark foreground. | Use the application's stage/ink theme tokens. |
| G10 | Medium | Open a record with a long exercise name on a phone: Close wrapped below the heading and scrolled away. | Wrapping title with a fixed-size close control in a sticky header. |
| G11 | Medium | Open a relation field whose selected option is below the native select's visible rows: its current selection was hard to discover. | Show selected record names above the selector without changing relation IDs or editing behavior. |
| G12 | Medium | Open a database or root breadcrumb in an account vault: an opaque storage key appeared as the workspace name. | Display the user-facing workspace name; keep stable keys for routing. |
| G13 | Medium | Sign in with an account, open mobile settings, leave the unrelated server-token field blank and Save/reconnect: validation rejected it. | Reuse account authentication for the same server. A different server still requires its own sign-in/token. |
| G14 | Low | Generate AI preview before saving enabled settings/a key, or while a new draft key is unsaved: requests failed confusingly. | Enable generation only when saved settings and a configured key are ready; explain the prerequisite inline. |

These fixes share the Angular UI used by the website and Capacitor APK. They introduce no database migration or live workout edits.

## Coverage

| Area | Screens and functional coverage |
|---|---|
| Files | All 54 snapshot files in both layouts: 25 exercise notes, 7 session notes, home note, 10 maps, native databases, legacy CSV/base files, interactive HTML, canvases and Excalidraw. |
| Account/workspaces | Sign-in methods, email, registration, token entry, workspace switcher, create/rename/delete confirmation, sharing invitation forms, profile, connected apps and settings. Destructive form submissions use synthetic integration fixtures. |
| Editor | Visual/source modes, insertion commands, block actions, formatting, typography, find/replace, links, appearance, properties and reminder forms. |
| Databases | Record forms, selected relations, property type forms, sorting/filtering, view settings and table/board/list/gallery/calendar/timeline/chart layouts. Existing regressions cover CRUD, formulas, rollups, imports, templates and failed writes. |
| Maps/graph | Content cards, current stale-record rendering, preserved curated rebuilds, local map paths, rejected saves, graph query/groups/error hints, AI settings and dark theme. |
| Canvas/drawing/HTML | Saved gym HTML interaction/search, canvas note/link forms, pan/zoom/select regressions, native Excalidraw load/edit/save and Mermaid document regressions. |
| Reminders | Seven current reminders inspected read-only, page reminder editing/recurrence controls captured on a copy; existing backend/browser recurrence and permission tests retained. |

## Data and infrastructure observations

- Nine saved maps have changed source databases. Their structure needs an explicit rebuild if current membership is wanted. That staleness is expected; G04 fixes their unreadable record cards. Curated maps are preserved rather than silently regenerated.
- One workout has a session label that disagrees with its linked session. The private report identifies the row. Its intended prescription cannot be inferred safely, so this audit does not change it.
- A deployed-UI probe encountered Render's cold-start page. That is recorded separately from application defects; no hosting plan or costs were changed.
- Early capture attempts used incorrect selectors for responsive controls and were corrected. Screens named FAILED record harness attempts, not independently confirmed application bugs.

## Verification and limits

Local verification passed:

| Check | Result |
|---|---|
| Frontend/shared module unit tests | 325 passed |
| Backend tests | 80 passed |
| Complete desktop/mobile browser suite | 82 passed |
| Optimized production browser suite | 14 passed |
| Local diagram converter | 3 passed |

The Android APK workflow is required on the PR; its result is linked there. The private gallery has 365 screenshots and a 54-file coverage index with both viewport links for every file. Added focused browser regressions for both layouts, a shared-module stale-record unit test and a backend key-removal regression. Production-build browser coverage is part of Android APK CI and now includes the audit regressions.

This is a broad, finite audit, not proof that every possible input, device, property combination or integration is defect-free. No original authenticated shared-browser tab or physical Android device was available. Screenshots use the real snapshot with intercepted APIs; actual provider sign-in, OAuth consent, remote invitation delivery, paid AI responses, native notification delivery and physical multitouch were not exercised against the owner's account. APK CI verifies the Android build; browser mobile emulation verifies the shared layout.

## Synthetic review screenshots

| AI modal — desktop | AI modal — 360×800 |
|---|---|
| ![Desktop AI modal](../screenshots/audit-ai-desktop.png) | ![Mobile AI modal](../screenshots/audit-ai-mobile.png) |

| Record — desktop | Record — 360×800 |
|---|---|
| ![Desktop record](../screenshots/audit-record-desktop.png) | ![Mobile record](../screenshots/audit-record-mobile.png) |
