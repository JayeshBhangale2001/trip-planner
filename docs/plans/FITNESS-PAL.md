# Fitness Pal

Status: FP1–FP5 implemented in PR #67 (`ce2c89f`), MCP App widget cards in PR #68 (`620c3f4`), and review follow-up fixes landed (USDA `X-Api-Key` header, snackbar Undo, shared `mindspace-theme`, synthetic barcode placeholder, equation operators, serving label formatting, `360x800` bottom clearance). Camera barcode scanning uses manual EAN/UPC entry for now; FP6 shell restyle is superseded by [NOTION-UI.md](NOTION-UI.md) (N1–N7); Neon database move in section 8 remains scheduled separately.

Jayesh's product is a diary he can talk to. He tells ChatGPT "today 100 g paneer, 20 g peanut butter, 2 rotis." ChatGPT is the brain. Mindspace MCP is the ledger. The phone app should feel like MyFitnessPal: a bottom tab bar, a calorie ring, meals, search, and a serving picker. It should not feel like the app builder.

The data stays in native Mindspace databases. The server stays the .NET API and the MCP endpoint. The phone stays the Capacitor APK.

ChatGPT can also show an inline card for each Fitness Pal tool result. The card contract, the one-line text fallback, and how to turn the cards on are in [MCP Apps](../MCP-APPS.md).

## UI mockups

These are AI-generated concept mockups with synthetic sample data. The build follows their layout, style, and Android feel; it is not pixel-exact. Source files are in [fitness-pal-mockups/](fitness-pal-mockups/).

| Dashboard | Diary |
|:---------:|:-----:|
| <img src="fitness-pal-mockups/01-dashboard.jpg" alt="Dashboard: calorie ring, macros, and today's meals" width="280"> | <img src="fitness-pal-mockups/02-diary.jpg" alt="Diary: meals grouped with a daily calorie total" width="280"> |
| Dashboard — calorie ring, macros, and today's meals | Diary — meals grouped with a daily calorie total |

| Add Food | Progress |
|:--------:|:--------:|
| <img src="fitness-pal-mockups/03-add-food.jpg" alt="Add Food: search, recents, and a serving picker" width="280"> | <img src="fitness-pal-mockups/04-progress.jpg" alt="Progress: weight, water, and weekly calories" width="280"> |
| Add Food — search, recents, and a serving picker | Progress — weight, water, and weekly calories |

## 1. Goals and non-goals

### Goals

- Log food from ChatGPT in one tool call when the food, amount, unit, and meal are clear.
- Show the day the way MyFitnessPal does: calories remaining, protein, carbohydrate, and fat, then breakfast, lunch, dinner, and snacks.
- Keep a nutrient snapshot on every diary row so a later catalog edit does not rewrite history.
- Run as a real Android layout at 360×800, with the same screens usable on the desktop site.
- Start from an empty vault named **Fitness**. Both server vaults were deleted on 6 Dec 2026. There is nothing to import.

### Non-goals

- Another composed app (`Mindspace.app.json` trees, presets, row slots, or the app builder). The owner does not want that UI for daily logging.
- A medical calculator, diet prescription, or invented calorie target. If no goal is set, the dashboard says so.
- Paid food databases, paid UI kits, or a Google Maps-style paid API. shadcn/ui, Tailwind, and Radix are used as their open licences allow. Components are copied into the repo.
- Device health sync (steps, Apple Health, Google Fit) in the first milestones. The dashboard can reserve a row for it.
- Rewriting F1, the Gym composition, or the Explore composition in the same pull request as this plan.

### How this relates to what is already built

| Existing work | What happens |
| --- | --- |
| F1 nutrition diary (`docs/connected-documents/FITNESS-APP.md`) | Stays in the repo. It is the proof that diary dates, per-serving macros, revision checks, and undo work. Fitness Pal does not extend that two-tab recipe. |
| F2 workout templates, F3 measurements and charts, F4 component SDK, F5 barcode providers | Superseded as the fitness roadmap. Their ideas move into FP4 (weight, water, exercise placeholder) and FP5 (barcode, offline). They are not built as composition slices. |
| AP4 Gym app, PR #61, merge `214dd0b` | Not the daily app. The create-gym command stays until FP2 is usable. A later PR can hide that button. Hiding is reversible. The Gym source is not deleted in FP1. |
| Explore app, PR #62, merge `119ca02` | Not part of the fitness product. It stays in the repo. It is not installed into the Fitness vault. |
| AP5 hardening and the study workspace | Parked. This plan does not cancel them and does not start them. |

Because the live vaults were deleted, retiring the old screens does not migrate rows. The old commands remain callable until an explicit hide PR. Restoring them is a git revert of that hide, not a data repair.

## 2. Architecture

Fitness Pal is a set of React 19 screens inside the current Angular shell. It does not go through the generic composition renderer.

```text
Capacitor WebView / browser
  Angular shell (unchanged routes, auth, vault switcher)
    #fitness-pal          React root
      tab screens         shadcn/ui + Tailwind, scoped to this root
        MCP + command API
          native *.database.json files in the Fitness vault
```

Tailwind must not restyle the Angular shell. The recommended setup is:

- A Tailwind build whose `important` selector is `#fitness-pal`.
- Preflight turned off for the global stylesheet.
- A small reset that applies only inside `#fitness-pal`.
- shadcn components copied under `web/mindspace-ui/src/app/fitness/ui/`, with their CSS variables defined on `#fitness-pal`, not on `html`.

Dark mode uses the existing theme preference. When that preference is "system", the fitness root follows the device. The Angular shell and the fitness root stay on the same mode so the status bar and the tab bar match.

The Fitness vault opens this root when `Fitness/Diary.database.json` exists. **Vault files** in More opens the current editor. `?builder=1` still opens the editor, matching the escape hatch the diary already has.

### Android

The layout baseline is 360×800. Desktop is the same screens with a centered column, not a different product.

| Need | Plan |
| --- | --- |
| Bottom tab bar | Fixed bar, 56 px plus `env(safe-area-inset-bottom)`. Tabs: Dashboard, Diary, Add, Progress, More. |
| Safe areas | Padding from `env(safe-area-inset-*)` on the header and the tab bar. |
| Back button | `@capacitor/app` `backButton` closes a sheet, then leaves a food detail, then leaves a day, and only then leaves the app. |
| Haptics | Light impact when a row is added. Skip haptics when the plugin is missing (desktop). |
| Pull to refresh | Reloads the open day or dashboard. It does not submit a queued write. |
| Offline queue | A pending `log_food` body is stored with its idempotency key and replayed once. See FP5. |
| Dark mode | Class `dark` on `#fitness-pal` only. |
| Touch | Controls are at least 44 px. No horizontal page scroll at 360 px. |

Capacitor plugins already in the app stay the ones we use. New plugin use is limited to haptics and the existing back-button listener. No paid native SDK.

## 3. Data model

All of these are native database files under `Fitness/` in the Fitness vault. Paths are created empty. They are not copies of the deleted vaults.

| File | Row |
| --- | --- |
| `Fitness/Foods.database.json` | Catalog food. `name`, `brand` (optional), `source` (`mindspace`, `usda`, `off`, `custom`), `sourceId`, `verified` (checkbox). Nutrients are **per 100 g** unless `basis` is `per_100_ml`. |
| `Fitness/Servings.database.json` | One food's household measures. `food` relation, `label` (`g`, `ml`, `piece`, `cup`, `roti`, or a custom name), `grams` (or ml when the food basis is volume). |
| `Fitness/Diary.database.json` | One logged line. `date` (`YYYY-MM-DD`), `meal` (`breakfast`, `lunch`, `dinner`, `snacks`), `mealUnspecified` (checkbox), `food` relation (optional when estimated), `label` (text the user said), `quantity`, `unit`, `grams`, `calories`, `protein`, `carbs`, `fat`, `source`, `estimate` (checkbox), `note`. The four nutrient fields are the **snapshot for this line**, already multiplied by the quantity. |
| `Fitness/Goals.database.json` | `date`, `calories`, `protein`, `carbs`, `fat`. The latest row on or before a day applies, same rule as F1. Empty means no goal. |
| `Fitness/Weight.database.json` | `date`, `kg`. One row per date. |
| `Fitness/Water.database.json` | `date`, `ml`. Quick add appends a row. The day total is the sum. |
| `Fitness/Exercise.database.json` | `date`, `name`, `minutes`, `calories` (optional, user-entered). Not added back into the food budget. |
| `Fitness/Recipes.database.json` | `name`, and child lines in `Fitness/Recipe items.database.json` (`recipe`, `food`, `quantity`, `unit`). Logging a recipe expands to diary lines. |
| `Fitness/Recents.database.json` | `food`, `lastUsed`, `count`. |
| `Fitness/Favorites.database.json` | `food`. |

Units accepted at the API are `g`, `ml`, `piece`, and `cup`. `roti` is a serving row on the roti food (one roti = a gram weight on that food), not a fifth global unit. A piece serving without a gram weight cannot be scaled. The tool returns that as a resolution error.

Diary dates follow F1: a calendar date in the user's local zone, not a UTC timestamp. Changing time zone does not move past rows.

An empty day is "nothing logged", not a measured zero. Totals sum the snapshot fields of that date.

## 4. MCP for ChatGPT

New tools write through the existing command service. They do not ask ChatGPT to assemble a raw database edit. Each write takes `idempotency_key`. The same key and the same body return the original receipt. A different body with a used key is rejected.

Readers can call the read tools. They cannot call the write tools.

### `log_food`

```json
{
  "vault": "Fitness",
  "idempotency_key": "chat-2026-12-06-paneer",
  "date": "2026-12-06",
  "items": [
    { "text": "paneer", "quantity": 100, "unit": "g", "meal": "lunch" },
    { "text": "peanut butter", "quantity": 20, "unit": "g", "meal": "lunch" },
    { "text": "roti", "quantity": 2, "unit": "piece", "meal": "lunch" }
  ]
}
```

`text` is what the person said. `food_id` may be sent instead after a search. The server resolves. It does not let the model invent a food id.

Resolution, per item:

1. Exact name, then alias, then a single strong search hit.
2. Several hits: do not write that item. Return `status: "ambiguous"` and up to 8 candidates (`id`, `name`, `brand`, `kcal_per_100g`).
3. No hit: do not guess. Return `status: "unresolved"`. If the caller also sent `estimate: true` plus `calories`, `protein`, `carbs`, and `fat` for the stated quantity, save one diary row with `estimate: true` and `source: "estimate"`.
4. A clear hit: convert the unit to grams using the food's serving rows, multiply the per-100 g nutrients, and store the snapshot.

The call is all-or-nothing for the items that are clear only if every item is clear. If any item is ambiguous or unresolved, **nothing is written**. The response lists the clear resolutions so ChatGPT can ask a follow-up and call again. That avoids a half-logged sentence.

`meal` may be omitted. The row is then `snacks` with `mealUnspecified: true`. The diary shows "Meal not set" so the person can move it. The server does not assume breakfast.

### Other tools

| Tool | Behaviour |
| --- | --- |
| `search_foods` | `query`, optional `limit` (1–20). Catalog only. No write. |
| `get_day_summary` | `date`. Entries by meal, snapshot totals, effective goal, remaining calories when a goal exists, water ml, weight if logged, exercise rows. |
| `update_diary_entry` | `id` plus fields to change. Recomputes the snapshot when quantity, unit, or food changes. Keeps `estimate` unless a catalog food replaces it. |
| `delete_diary_entry` | `id`. |
| `set_goals` | `date`, `calories`, `protein`, `carbs`, `fat`. All four numbers are required. Replaces the row for that date only. |
| `log_weight` | `date`, `kg`. |
| `log_water` | `date`, `ml` added, not a new total. |
| `undo_last_fitness_write` | Uses the command receipt for `idempotency_key`. A newer edit to that file blocks undo. |

### Example

Person: "today 100 g paneer, 20 g peanut butter, 2 rotis."

ChatGPT calls `log_food` as above. Two catalog hits are unique. "roti" matches one staple with a piece serving. Response:

```json
{
  "status": "logged",
  "date": "2026-12-06",
  "idempotency_key": "chat-2026-12-06-paneer",
  "entries": [
    { "id": "d1", "label": "Paneer", "quantity": 100, "unit": "g", "calories": 265, "estimate": false },
    { "id": "d2", "label": "Peanut butter", "quantity": 20, "unit": "g", "calories": 118, "estimate": false },
    { "id": "d3", "label": "Roti", "quantity": 2, "unit": "piece", "calories": 208, "estimate": false }
  ]
}
```

The numbers above are illustrative. FP1 stores whatever the seed rows contain.

Person: "add a protein bar."

```json
{
  "status": "needs_input",
  "wrote": false,
  "items": [
    {
      "text": "protein bar",
      "status": "ambiguous",
      "candidates": [
        { "id": "off-1", "name": "Example bar", "brand": "A", "kcal_per_100g": 380 },
        { "id": "off-2", "name": "Example bar", "brand": "B", "kcal_per_100g": 410 }
      ]
    }
  ]
}
```

ChatGPT asks which bar. It does not pick A.

Person: "log 1 bowl of something I made, about 400 kcal."

ChatGPT may retry that item with `estimate: true` and the four nutrient fields. The diary badges it **Check this**.

## 5. Nutrition sources

Free sources only.

| Source | Use | Licence note |
| --- | --- | --- |
| Mindspace seed | Roti, paneer, peanut butter, and a short staple list shipped in the repo as data we authored. | Ours. Values are cited in the seed file comments only when the owner confirms the citation. |
| USDA FoodData Central | Search and import for generic foods. | US government work, public domain. The API wants a free key. The key is an environment variable on the server, never a repo file and never a tool argument. |
| Open Food Facts | Barcode and packaged foods in FP5. | Open Database Licence. Attribute Open Food Facts. Cache the product we showed the user. Do not republish the whole dump inside the app. |
| IFCT 2017 | Indian cooked foods, if we can redistribute rows. | Do not vendor the full tables in FP1. Confirm redistribution before copying NIN/ICMR rows into git. Until then, Indian staples are Mindspace seed foods or user custom foods. |

Cache: a resolved USDA or Open Food Facts food is copied into `Fitness/Foods.database.json` with `source` and `sourceId`. Later diary lines snapshot nutrients from that copy. Refreshing a catalog row does not change old diary snapshots.

Custom food: the Food detail screen and a `create_custom_food` tool (FP3) take a name, a per-100 g nutrient row, and at least one serving. `source` is `custom`.

Water and exercise are not nutrition lookups.

## 6. Screens

shadcn/ui components are the ones copied into the repo (MIT). Names below are the shadcn registry names.

### Dashboard

Calories-remaining ring, three macro bars, and a quiet row for steps/exercise that can say "Not connected".

Components: `Card`, `Progress`, `Badge`, `Button`. The ring is a small SVG in the card, not a chart library, so FP2 does not take a new dependency. Numbers use the day summary.

### Diary

One day. Segments for breakfast, lunch, dinner, and snacks. Each line shows the name, quantity, unit, and calories. An estimate shows a `Badge` "Check this". A meal-not-set line shows "Meal not set".

Actions: add, quick-add from recents, copy yesterday (creates new rows with new ids and today's date). Swipe or a menu deletes, with undo.

Components: `Tabs` or a vertical stack of `Card`, `Button`, `DropdownMenu`, `Sheet` for the add flow, `Badge`, `Separator`.

### Food search

Search field, then recents, favorites, and results. Barcode is a disabled row until FP5, then a `Button` that opens the camera.

Components: `Input`, `Command`, `ScrollArea`, `Badge`, `Button`, `Empty`.

### Food detail

Name, brand, nutrient preview for the chosen serving, quantity stepper, serving `Select` (100 g, piece, cup, roti when that food has it). Save posts one diary line.

Components: `Select`, `Input`, `Label`, `Button`, `RadioGroup` if the serving list is short, `Card`.

### Goals

Four fields: calories, protein, carbohydrate, fat. Save writes a goal row for the selected date. The screen states that this is the owner's target, not a calculated recommendation.

Components: `Field` / `Label`, `Input`, `Button`, `Card`.

### Progress

Weight list and a simple line. Water total for today with +250 ml. Exercise list is add-by-name until a real exercise catalog exists.

Components: `Chart` only if we accept Recharts (MIT) in FP4. If we want zero new chart code, FP4 uses a CSS bar list and defers the line to a follow-up. Recommended default: a dependency-free SVG polyline in FP4, and no Recharts until we need more than one series.

### More

Vault name, theme, units reminder, Open Food Facts attribution, link to vault files, and sign-out using the existing session.

Components: `Separator`, `Switch`, `Button`, `Card`.

Desktop shows the same blocks in one column at about 480 px, centered in the shell. The tab bar stays at the bottom so the phone and the desktop build one layout.

## 7. Milestones

Each milestone is one PR. It merges only after the checks job and the Android APK job are green. UI milestones include desktop and 360×800 screenshots. No milestone starts real logging on Render until the database move in section 8 is done.

### FP1 — Catalog, diary files, and `log_food`

- Seed staples and the database files above, created only when missing.
- `log_food`, `search_foods`, `get_day_summary`, update, delete, undo.
- Ambiguous and unresolved items write nothing.
- Estimate rows require `estimate: true` and all four nutrients.
- Unit tests for roti pieces, grams, ambiguity, idempotency, and the local diary date.
- No new phone screens required beyond a developer page if the tests need one. Acceptance is the MCP contract.

### FP2 — Shell, Dashboard, Diary

- Design target: the [Dashboard and Diary mockups](#ui-mockups).
- `#fitness-pal` root, scoped Tailwind, bottom tabs, safe areas, back button closes a sheet first.
- Dashboard ring and macro bars. Diary grouped by meal.
- Opening the Fitness vault with a diary file shows this app. `?builder=1` still opens the editor.
- Screenshots at desktop width and 360×800, light and dark.
- Hide is not required yet. The old create-gym and create-diary buttons may remain.

### FP3 — Search, detail, quick add

- Design target: the [Add Food mockup](#ui-mockups).
- Search with recents and favorites.
- Serving picker and custom food.
- Quick add and copy yesterday.
- ChatGPT and the phone write the same snapshot fields.
- Screenshots of search and detail at both sizes.

### FP4 — Goals, weight, water, exercise placeholder

- Design target: the [Progress mockup](#ui-mockups).
- `set_goals`, `log_weight`, `log_water`.
- Progress list and an SVG weight line when at least two weights exist. No invented history.
- Exercise rows display and do not change calories remaining.
- Empty goal copy is explicit.

### FP5 — Barcode, offline, polish

- Open Food Facts barcode lookup. Attribution is visible in More.
- Offline queue for `log_food` with the same idempotency key. Reconnect sends once.
- Pull to refresh, haptics on a successful add, 360×800 pass for overflow and the tab bar.
- USDA import behind the free key if the key is configured. If it is missing, search still works against the local catalog.

### FP6 — Optional restyle

- Not required for the diary to be done.
- If we do it, shadcn styling for the surrounding shell is a separate PR. The Angular shell is not rewritten in FP2–FP5.

A hide PR can sit between FP2 and FP3: remove the default buttons for the F1 diary, the Gym composition, and the Explore composition. The commands stay in git. That PR is optional and reversible.

## 8. Database prerequisite

`mindspace-db` is the free Render Postgres named in `render.yaml`. Free Render Postgres expires. This one expires **13 Dec 2026**.

Before FP1 writes a real diary:

1. Create a free Neon project and a database. Neon is the recommended host because the free tier is enough for one user's diary and it speaks normal Postgres.
2. Put the Neon connection string in the Render service environment as `DATABASE_URL`, entered in the dashboard. Do not commit it. Do not print it.
3. Stop pointing `DATABASE_URL` at `fromDatabase: mindspace-db` in the same change, so a blueprint sync cannot recreate a second free Render database.
4. Boot the API against Neon, create the empty **Fitness** vault, and only then use `log_food`.

Until that move, FP1 can land as code and tests against the local test database. It must not be treated as the place Jayesh logs lunch.

## 9. Risks and defaults

The defaults are also recorded in `ASSUMPTIONS.md`.

| Risk or choice | Default |
| --- | --- |
| Old Gym and Explore buttons confuse the new app | Leave them until FP2 works, then hide them in a separate PR. Do not delete the source in FP1. |
| ChatGPT guesses a branded food | Server returns candidates and writes nothing. |
| ChatGPT guesses a meal | Unspecified meal becomes snacks and is flagged. |
| ChatGPT invents nutrients | Stored only with `estimate: true`, and the diary badges the row. |
| IFCT licence is unclear | Do not vendor the full tables. Seed a few staples ourselves. |
| USDA key | Environment variable, optional until FP5. |
| Calorie target | None until `set_goals`. No TDEE formula. |
| Exercise calories | Shown apart from the food budget. They do not increase calories remaining. |
| Water | 2000 ml goal and 250 ml quick add, as a setting, not advice. |
| Tailwind leaks into Angular | Scope utilities to `#fitness-pal` and leave preflight off globally. |
| Half a sentence is logged | One ambiguous item rolls back the whole `log_food` call. |
| Offline retry double-logs | Replay uses the original idempotency key. |
| Time zone | Diary `date` is a local calendar date, same rule as F1. |

Open point for the owner: after FP2, confirm that the Gym and Explore create buttons should disappear from the shell. The plan assumes yes, in a later PR, not in the plan PR.
