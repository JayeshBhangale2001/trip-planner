# Explore World app

Explore World is a version-2 app at `Apps/Explore.app.json`. It is one more app in the vault list. It does not replace `Mindspace.app.json`, and it does not edit notes such as `Places/Leh.md`.

## Install

Desktop: **Create Explore World app**, or command palette **App: Create an Explore World app**. Phone: **New → Create Explore World app**. `prepare_explore_app_install` plans the same command and does not write. `get_app_composition_starter` with `template=explore` returns the empty files.

The command creates:

- `Apps/Explore.app.json`
- `Apps/Explore/Places.database.json` and `Apps/Explore/Trips.database.json` when those paths are absent
- `Components/Explore/Place title.app-component.json` when that preset is absent

An existing database is kept when its property ids and types match. Its rows are not rewritten. A note path is never an install target. If the vault already has another app, that app stays active. Switch to **Explore World** to open this one.

The databases start empty. The screenshot rows are test data, not a copy of the live vault.

## What the screens use

Map plots place latitude and longitude on an OpenStreetMap map and links the selected place to Google Maps with `https://www.google.com/maps/search/?api=1&query=lat,lon`. No API key is used. Place rows reuse the `place-title` preset and show country, region, and the stored maps link. Places and Trips have forms for create, edit, and delete. Wishlist lists places whose wishlist checkbox is on.

The app theme uses the teal accent, `colorScheme: inherit`, and the vault style tokens when `Mindspace.styles.json` exists. Otherwise it uses the built-in light and dark palettes. Publication preview is the existing read-only desktop and phone frame. It does not write.

## Left out

The app does not import live place notes, distances, or route tables. It does not rewrite a note into a database row. Workout sessions, measurements, charts, the study workspace, and production hardening are not part of this app.
