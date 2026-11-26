# Fitness app — Today and Diary (F1)

This first slice adds a React application surface inside an existing server vault. It uses native databases and the existing command service; no HTML snapshot, separate nutrition store, shell migration or fabricated food/history is involved. Markdown, canvas, component definitions and database editors remain available in the builder.

## Install and open

Desktop: **Create fitness diary app** in the Pages sidebar toolbar, or command palette **App: Create a fitness diary (Today and Diary)**. Phone/APK: **New → Create fitness diary app**. Installation is a single create-only transaction for `Mindspace.app.json`, `Fitness/Food diary.database.json` and `Fitness/Nutrition goals.database.json`. An occupied path rejects the entire installation. It does not overwrite the archived PPL plan or other vault content.

A vault with `Mindspace.app.json` opens in app mode at its root. **Open builder** returns to the existing editor; **Return to fitness app** opens Today. Explicit file deep links still open the builder. The root manifest is versioned and declares a registered first-party recipe plus safe database bindings; this release supports only `nutrition-diary`, not arbitrary application source or custom navigation recipes.

The URL query parameters `app=today|diary` and `date=YYYY-MM-DD` preserve tab/date navigation through Back/Forward. Invalid dates fall back to the device's local today. Dates represent diary dates, not UTC instants. No past entries move when the device time zone changes. The two-tab app navigation replaces the editor's mobile navigation while app mode is active.

## Daily use

- **Today:** calorie goal, food and remaining/over-target summary; protein/carbohydrate/fat bars; meal cards and quick food entry.
- **Diary:** meal-organized entries and daily totals, previous/next date and direct date selection.
- Food entry records food name, meal, serving description, number of servings and calories/macros **per serving**. Totals multiply per-serving values by quantity. Historical entries store their own nutrition snapshot; no external food database changes them.
- Open an entry to edit it, or remove it and use **Undo last change**. A newer change to that database prevents undo rather than overwriting it.
- **Set targets** explicitly enters calories and all three macro goals for the selected effective date. The most recent goal on or before a day applies to it. Earlier dates retain earlier targets. No target is guessed. Exercise calories are not added back.
- An empty day means no entries, not measured zero intake. Calories/macros are manually supplied; this is not a verified food database, recommendation engine or diagnosis.

## Shared platform contracts

`lib/diary-app.ts` supplies a pure manifest/recipe contract, typed entry forms, date handling, native database validation, day aggregation and prepared record changes. The same code runs in the browser and .NET/Jint MCP engine. The React metric/progress components are first-party reusable functions. Broader catalog exposure, JSX-authored custom forms and arbitrary hooks/imports remain later component-platform work.

App files use the normal vault permissions and export format. The recipe supports up to 10,000 records per database and 2 MB of source; it reads the bounded cached database for each day. Indexed server-side history queries, archive rollover and large-history performance are follow-ups, not claimed here.

Each save freezes a command payload, expected file revision and stable idempotency key. Response interruption exposes **Retry pending save**, which resends the exact request and returns the original receipt. Reload recovery uses session storage scoped by server/vault and a SHA-256 digest of account identity (or the legacy token); raw credentials are never stored by this feature. It does not claim cross-device or browser-process-durable offline drafts. Unsubmitted food form inputs remain in React memory until navigation/reload. Unsaved forms must be saved or cancelled before in-app tab/date/builder changes.

**Clear pending request** is an explicit escape hatch after conflicts. It refreshes the diary and closes the old form. The status explains that a lost response may already have saved the entry; inspect the diary before adding it again. Pending requests do not auto-submit on mount or reconnect. Read-only users can view app data but cannot log, edit targets, undo or install. Writes require a server vault in this slice; local-folder/ZIP views are read-only.

## MCP

Catalog: 106 tools after this slice.

1. `get_diary_app_recipe` returns the manifest and empty native-database create operations without writing.
2. `read_diary_day(date, vault)` returns food entries, scaled totals, effective targets and remaining calories.
3. `prepare_diary_change(change_json, expected_revision, vault)` validates one change and returns one revision-checked command operation without writing. Changes are `add`, `edit`, `delete` or `goal`. Read the relevant database first for its current revision. Preserve the complete returned operation.
4. Submit through `submit_vault_command` with a stable key and the returned operation array. Retry the same operations/key. Undo through `undo_vault_command`.

Ordinary database/file tools remain supported. Server reads and submitted commands check the approved vault and account; there is no app-only privileged data channel. Refresh ChatGPT connector discovery to load newly deployed tools.

## Next slices

- F2: workout templates versus performed sessions/sets, last performance, resumable active session and persisted rest timers.
- F3: body measurements, goal history UI and accessible date-range progress charts.
- F4: richer reusable component/data SDK authoring and isolated full React runtime.
- F5: food search/barcodes after provider setup, device health integrations and verified Android background/offline behavior.

No workout logging, water logging, barcode lookup, weight history or charts are claimed by F1. The original backup/archive is kept separate from active app records. PR screenshots and test/Android build evidence are release gates; physical-device behavior still needs a device check.
