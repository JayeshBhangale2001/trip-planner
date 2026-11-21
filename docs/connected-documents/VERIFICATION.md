# Verification record

Fixtures are synthetic; no private vault screenshots or credentials are committed.

- Frontend/shared unit suite: 369 passing tests, 24 files.
- Backend suite: 89 passing tests, including actual MCP discovery with 71 tools, revision checks, action replay/trash, folder moves and execution of both Welcome examples.
- Editor/database integration run: 32 desktop/mobile checks passed, including rich row pages, database buttons, forms, the existing editor and a 10,000-row virtualized grid.
- Optimized production-build browser suite: 32 checks passed, including the complete connected-document gate. The final complete-suite result is also recorded in the PR/CI checks.
- Android: the existing workflow installs the same locked dependencies, runs regressions and compiles the Capacitor APK. Connected-document checks are included in its production-browser gate.

The 10,000-row fixture mounted fewer than 200 row elements and reached the last record; the measured open/engine-check/last-row sequence was approximately 2.4–3.1 seconds in the local headless environment. This is a fixture baseline, not a performance guarantee for every device, wide auto-height layout or component-heavy database.

Map tile requests are deliberately blocked in connected-document regressions to verify offline marker/card behaviour. Live tile service availability is not a prerequisite for reading or editing a page. Existing file-format regressions continue to run alongside the new document tests.
