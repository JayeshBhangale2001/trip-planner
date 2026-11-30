# Gym app from shared components

The Gym app is a version-2 composition. It uses the same screens a person needs for food and targets, and the same component registry as the expense tracker. The renderer has no gym-specific branch.

## Install

Desktop: **Create gym app** in the workspace tools, or command palette **App: Create a gym app from shared components**. Phone: **New → Create gym app**.

`prepare_gym_app_install` plans the same command and does not write. Submit every returned operation with `submit_vault_command`. `get_app_composition_starter` with `template=gym` returns the empty files. Prefer the planner when a vault already has food or goal data.

The command creates `Apps/Gym.app.json`. It creates `Fitness/Food diary.database.json` and `Fitness/Nutrition goals.database.json` only when those paths are absent. An existing database is kept when its property ids, types, and meal options match. Its rows are not rewritten. A database that no longer has the expected fields rejects the whole install.

`Mindspace.app.json` is not replaced. A vault that already has that file keeps it as the active app. Switch to Gym to open the new screens. A vault with neither an app list nor `Mindspace.app.json` opens Gym. The v1 fitness recipe remains available from **Create fitness diary app**.

## Today, Diary, and Targets

Today asks for a diary date as `YYYY-MM-DD`. Calories and macros multiply the per-serving value by the number of servings. The target is the latest goal whose effective date is on or before the diary date. A later goal does not apply early. No target is invented. An empty day is not measured zero.

Diary saves and edits food on that date. The food's own date has to match the diary date, or the save is refused. Targets saves a named goal. Saving a goal does not change food logs.

Queries may use `compare` of `eq`, `lte`, or `gte`, an optional `window` of 1–100 rows after sorting, and `sumScale` to multiply a numeric sum by another numeric property. Those are generic query features. Existing queries that omit them keep their previous totals.

## MCP

`read_app_composition`, `query_app_records`, and the prepare tools take an optional app path. When it is omitted, the active app is used, or `Mindspace.app.json` when the vault has no app list. Pass `Apps/Gym.app.json` to read Gym while another app is active. Moving a database rewrites query paths in every `.app.json`, including Gym.

Workout sessions, measurements, charts, and the study workspace are later slices. This install does not add them and does not rewrite a live vault.
