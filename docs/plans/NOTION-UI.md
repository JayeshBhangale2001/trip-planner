# Mindspace → Notion-style UI

Status: **approved plan.** Jayesh approved the mockups and the UX spec. This document is the implementation plan after reading `main` at `ce2c89f` (Fitness Pal, PR #67). No shell code changes in the plan PR. Synthetic sample content only.

The images live in [notion-ui-mockups/](notion-ui-mockups/). Web frames are 1280×720 and phone frames are 720×1280 because that is what the generator outputs. The layout targets are **1440 wide** and **360×800**.

## Goals

The colours are already Notion's (`src/notion.scss`: text `#37352F`, sidebar `#F7F7F5`, accent `#2383E2`). Page icons, covers, a slash catalog, block gutters and a selection toolbar already exist. The gap is **navigation and chrome**, on the web and in the Capacitor APK.

- Web should read like Notion web: a quiet sidebar, a thin top bar, and a centred page. Mini apps stay inside that frame.
- The APK should read like the Notion mobile app: Home with Recents, a four-item bottom bar, a drawer, and a formatting bar above the keyboard.
- Markdown stays the storage format. Source mode, databases, canvas, graph, mind map, reminders, vault permissions and MCP stay. This track does not add a paid library, a paid API, or a second editor.
- Desktop and 360×800 both keep working. Keyboard access stays. Android Back keeps its current order, extended for the new drawer.

## Where the code is today

| Surface | What it does now | Main files |
|---|---|---|
| Shell route | If Fitness Pal's diary exists and the URL has no file, the React app **replaces** the workspace. Composed apps do the same at the vault root. A floating "Return to Fitness Pal" sits over a file. | `shell.component.ts`, `app.routes.ts` |
| Desktop workspace | Sidebar header already holds the vault switcher. Under it: two rows of small tool icons (explorer / search / bookmarks, then graph, mind map, installers, command palette, settings). File tree is one flat tree from `buildTree`. Bookmarks are a separate tab. | `workspace.component.ts`, `explorer.component.ts`, `vault-switcher.component.ts` |
| Page chrome | Breadcrumbs sit in `.note-head`. `app-file-mode` draws a persistent Read / Visual / Source bar. `visual-page.component.html` draws a persistent Insert / T / colour / grip / find / undo / redo bar (`.page-tools`) between the title and the blocks, plus a word-count footer. A second formatting row appears only when `mindspace-editor-toolbar` is on. | `file-mode.component.ts`, `visual-page.component.html`, `page-appearance.component.ts` |
| Palette | `Ctrl+P` opens commands, `Ctrl+O` opens notes, `Ctrl+Shift+F` opens sidebar search. One list, no preview pane. `Ctrl+\` splits the pane. `Ctrl+Shift+B` collapses the sidebar. | `palette.component.ts` |
| Editor | Tiptap 3 (`@tiptap/core` 3.x, starter-kit, task list, table, image, placeholder, markdown). `PAGE_COMMANDS` in `editor-commands.ts` is the visual catalog (Text, Lists, Tables, Media, Knowledge, Advanced). Gutters, drag, and a selection toolbar already render. A smaller `SLASH_COMMANDS` list still feeds source snippets. | `visual-page.component.ts`, `lib/editor-commands.ts`, `lib/slash-commands.ts` |
| Mobile | Separate `mobile-shell.component.ts`. Top bar is a hamburger plus the vault name. Bottom bar is Home / Search / New / Settings, plus a floating "+". Home is a search button, favourites, and a flat recent list. The drawer is a page list. Covers and icons render on the page. | `mobile-shell.component.ts`, `mobile.scss` |
| Inbox data | Personal reminders already have an in-app list (`reminders.component.ts`, `RemindersService.due()`). There is no mentions feed and no app-notification feed. File trash is `VaultApi.trash` inside the vault switcher, not a sidebar row. | `reminders.service.ts`, `vault-switcher.component.ts` |
| Apps | Fitness Pal is detected by `Fitness/Diary.database.json`. Other apps are `Mindspace.apps.json` entries (`lib/app-registry.ts`) rendered by `app-composition` / `diary-app`. Nothing uses front matter `mindspace-app` yet. | `lib/fitness-pal.ts`, `lib/app-registry.ts` |
| Theme | Light and dark tokens exist. Dark sidebar is already `#202020` and the stage is `#191919`. Accent in dark is `#529cca`, not the light `#2383E2`. Theme follows the saved choice, default light. System preference is not followed. | `notion.scss` |

Current screens, for comparison:

| Desktop page | Desktop Fitness Pal | Phone page | Phone Fitness Pal |
|---|---|---|---|
| ![Current desktop page](notion-ui-mockups/current-ui/notion-page-desktop-light.png) | ![Current desktop Fitness Pal](notion-ui-mockups/current-ui/fitness-pal-desktop.png) | ![Current phone page](notion-ui-mockups/current-ui/notion-page-mobile-light.png) | ![Current phone Fitness Pal](notion-ui-mockups/current-ui/fitness-pal-mobile.png) |

## Decisions

Recorded in `ASSUMPTIONS.md` (10 Dec 2026).

1. **Inbox** is reminders, mentions, and app notifications. Reminders reuse `RemindersService`. Mentions are wikilinks and block references that point at the open account's pages and were added since the inbox was last opened (client-side, from the vault text; no new MCP tool). App notifications are local events the shell already knows: a successful install, a failed save, and a reminder that just became due. There is no assistant activity log in the vault today, so "ChatGPT logged lunch" is **not** a separate store. If a later change log can name an MCP actor without reading secrets, the inbox can show that line then. Until then the inbox does not invent one.
2. **Sidebar groups by top-level folder.** `Fitness/Weekly meal plan.md` sits under a Fitness section. Root notes sit in a Pages section. The tree inside a section stays the existing `buildTree` nesting. Folders remain pages: clicking the section label opens that folder's note when one exists, and the chevron expands children.
3. **On a phone, inside a mini app, the app tab bar replaces the Mindspace bottom bar.** The shell never shows two bottom bars. Back leaves the app and returns to Home, which restores the Mindspace bar.
4. **Do not merge or rebase PR #63.** See [Libraries](#libraries).
5. **Keep `Ctrl+\` as Split right** and **`Ctrl+Shift+B` as collapse sidebar.** The spec's "collapse with Ctrl+\" would steal the shortcut the workspace, command list and tests already use for a split. The sidebar button stays.
6. **`Ctrl+P` stays the command palette. `Ctrl+K` opens the same palette** when the event target is not a text field or the editor. Inside the editor, the existing link command keeps `Ctrl+K`. `Ctrl+O` stays quick-open.
7. **Web Home** is a page in the content column (recents, favorites, pinned apps), not a third sidebar tab. Choosing Home clears the active file tab. Search in the sidebar opens the palette (N3); until N3 it focuses the existing search field inside the palette's switcher mode.

## Mockups that are not binding

These are generation slips. Ship the corrected text.

| Mockup | What it shows | What to ship |
|---|---|---|
| `m4-fitness-pal.png` | Fat row `9.0/50 g` | Fat goal stays the app's real target. The sample in the spec is **60 g**. Do not hard-code 50 g from the picture. |
| `w3-fitness-pal-embedded.png` | Breadcrumb may not read Apps / Fitness Pal | Breadcrumb is **Apps / Fitness Pal** (icon, title, App pill on the compact header). |
| `w4-command-palette.png` | Footer hint reads "Ctrl" | Footer hint is **Ctrl ↵** for the highlighted action. |

Covers in the mockups are photographs. The app keeps vault images and solid colours. Do not hotlink those photos.

## Navigation

### Web (desktop, 1440)

Sidebar **240 px**, `#F7F7F5`, always visible, collapsible with the existing control (`Ctrl+Shift+B` and the top-bar button). Width still drags between 220 and 400 (`mindspace-left-width`).

From top to bottom:

1. **Vault switcher.** "M" avatar, "Mindspace", chevron, and the current vault name underneath ("Personal vault" when the vault is the default Mindspace vault; otherwise the vault's display name). The existing switcher menu keeps New / Rename / Delete / export. It moves nowhere: it is already the sidebar header. The label and avatar change.
2. **Search, Home, Inbox.** Search opens the palette. Home opens the home column. Inbox opens the inbox panel and shows a count badge (due reminders + unseen mentions + unseen app notices).
3. **Favorites.** The existing per-vault bookmark list (`mindspace-bookmarks:{vault}`). Star on the top bar toggles the current page.
4. **Page tree grouped by top-level folder.** 28 px rows, 14 px text, 20 px indent. Chevron on hover (always visible on touch and on the open folder). Selected row uses the existing hover grey. Hover shows "+" (new subpage) and "…" (rename, move, favorite, delete). Drag and drop stays the explorer's HTML5 move.
5. **Apps.** Installed mini apps: Fitness Pal when its diary file exists, plus every entry in `Mindspace.apps.json` (Trip Planner / diary, Explore World, Gym, and anything the vault actually has). Install actions leave the icon ribbon and live in this section's "…" and in the command palette.
6. **Bottom: Settings, Trash.** Settings is the existing dialog. Trash opens the recoverable file list the switcher already loads (`VaultApi.trash`), still revision-checked restore.

**Top bar, 45 px.** Breadcrumbs on the left (the current crumb buttons, including the folder browser). On the right: Share (opens the existing vault sharing panel when the vault is a server vault; disabled with an explanation on a local vault), the favourite star, and "…". The "…" menu holds page details (right sidebar), Read / Visual / Source, export, history (reminder history for this page plus the local undo entry point), mind map, and focus mode. The persistent `.page-tools` bar and the Read / Visual / Source strip leave the page body.

**Main column.** White, content about **720 px** centred. A full-page app may widen to about **960 px**. Graph, canvas, database and drawing views keep the full stage: they are tools, not a prose column. The right sidebar (backlinks, outline, tags, local graph, properties) stays closed by default and opens from "…".

Tabs and split panes stay. They sit in the top bar's second line only when more than one tab is open, so a single note does not show an Obsidian tab strip.

### Mobile and APK (360×800)

`PlatformService.mobile()` stays the switch (under 768 px, or Capacitor even when the WebView is wider).

- **Bottom bar, four items:** Home, Search, Inbox, and a blue **New** (+) that creates a page. Settings moves into the drawer. The extra floating "+" goes away so New is the only create button.
- **Home:** vault switcher in the top bar (avatar, Mindspace, chevron), a Home title, a horizontal **Recents** scroller (cover thumbnail, icon, title — last opened pages, newest first), **Favorites**, then the **Pages** tree with the same top-level sections as the desktop sidebar.
- **Drawer (M3):** edge swipe or the vault name. Vault switcher, search, Home, Inbox, Favorites, the full tree, Apps, Settings, Trash, and a compose button. Android Back closes the drawer before it walks page history.
- **Page:** top bar with back "‹", parent breadcrumb, star, and "…". Android Back goes back one page, then closes the drawer, then exits. That matches the current `backButton` order once the drawer is included.
- **Search (M5):** its own screen. Filter chips: All, Pages, Apps, then the vault's top-level folder names. Recent searches stay in `localStorage` (`mindspace-recent-searches:{vault}`, last 8). The desktop palette is not shown on a phone.

## Components

- **Sidebar tree.** Restyle `app-explorer`. Do not replace `buildTree`, upload, or the context menu. Add section labels and the hover "+" / "…". Emoji comes from front matter `icon`, with a default page icon from `app-icon`.
- **Page header.** `app-page-appearance` already paints cover and icon. N2 tightens it to the mockup: cover is the content width and about 30vh (capped near 200 px on a phone); icon is 78 px on web and about 64 px on a phone, overlapping the cover; title is 40 px on web and 32 px on a phone. Hover (or the "…" menu on touch) offers Add icon, Add cover, and Add comment. Comment stays the existing Markdown comment syntax; this track does not add a collaboration thread.
- **Block editor.** Keep Tiptap and `.md` as canonical. N2 restyles the gutter ("+" and "⋮⋮"), the block menu (turn into, duplicate, delete, colour, move), and the selection toolbar (bold, italic, underline, strike, code, link, colour, turn into). Enter, Backspace on an empty block, Tab / Shift+Tab, and the markdown shortcuts `# `, `- `, `[] `, `> `, and a code fence stay on the existing input rules. Storage does not change.
- **Slash menu.** Same `PAGE_COMMANDS` catalog. N2 presents it as Basic blocks, then a **Mindspace** group (Fitness Pal dashboard, Trip itinerary, Graph view, Canvas, Database — each inserts the existing block or a link, see Apps), then Media, then Advanced. Arrow keys, Enter, and Esc stay. On a phone the menu is the existing sheet, also opened from "+" on the keyboard toolbar.
- **Command palette.** N3 widens `app-palette` to about 640 px: best matches (title and path), then actions (New page, Open app, Switch vault, Toggle dark mode), and a right-hand preview of the highlighted note's first lines. Footer shows the corrected **Ctrl ↵** hint. Phone uses the Search screen instead.
- **Mobile keyboard toolbar (N5).** A horizontally scrolling bar shown while the page is in Visual edit: +, Aa, B, I, list, to-do, @ mention, image, undo, hide keyboard. Position uses the Capacitor Keyboard events that are already dependencies (`keyboardDidShow` / `keyboardWillShow`) and `visualViewport` on the mobile web. It does not cover the bottom bar, because the bottom bar hides while editing a page.

## Mini apps inside the shell

Today `shell.component.ts` mounts Fitness Pal or a composition **instead of** the workspace whenever the URL has no file. N6 stops that takeover.

- An app page is a normal note whose front matter contains `mindspace-app: fitness-pal` (or `trip-planner`, `explore-world`, `gym`, or a vault app id). Creating that page does not move the diary databases. The body can hold the summary the mockup shows (callout, to-dos, links). The app renderer is chosen by the front matter, not by "URL has no file".
- **Web (W3).** The page header collapses to one row: icon, title, and an "App" pill. Breadcrumb reads `Apps / Fitness Pal`. The React app renders under that row, up to ~960 px, with its own tab bar. The shell sidebar stays. `?builder=1` still opens the builder inside the workspace, as it does now.
- **Mobile (M4).** The page top bar (back, breadcrumb, star, "…") stays. The app's tab bar is the only bottom bar. Back returns to Home.
- **Embed block.** `/Fitness Pal dashboard` (and the same for Trip itinerary) inserts a Markdown link plus a fenced marker the visual editor already round-trips, rendered as a card with an Open button. It does not mount a second live diary inside the note. Opening the card navigates to the app page. This keeps one Fitness Pal store and avoids two writers.
- **Trips.** A "Goa Trip" note is an ordinary page. It can link child notes (Itinerary, Packing list) and embed the Trip Planner card. The Trip Planner app page uses `mindspace-app: trip-planner` and mounts the existing diary / composition host, not a new trip engine.
- The vault root `/` and `/v/{vault}` open **Home**, not the app. Deep links to a file are unchanged. A bookmark to Fitness Pal opens the app page.

Fitness Pal's own screens, nutrients and MCP tools are out of scope. N6 only changes how the shell hosts them. The fat-goal slip in M4 is not a data change.

## Dark mode

N7 aligns the dark tokens with the approved palette and with `w1-home-dark.png`:

| Token | Dark value |
|---|---|
| Sidebar | `#202020` (already) |
| Content | `#191919` (already) |
| Cards | `#252525` (today the card is `#202020`) |
| Borders | `#2F2F2F` (today `#323230`) |
| Text / headings | `#D4D4D4` / `#FFFFFF` |
| Accent | `#2383E2` in both themes (today dark uses `#529cca`) |

The theme follows the system setting when the saved choice is `system`. Settings keeps an explicit Light / Dark / System control. The saved key remains `mindspace-theme`, with `system` as a new value; existing `light` and `dark` values stay. Covers keep their own colours. Graphs, canvas and Excalidraw keep their own surfaces, recolored only where they already read `--graph-bg` / `--canvas-background`.

## Libraries

Free and already in the repo, or an MIT package we already load.

- **Shell:** Angular 22. Restyle `workspace.component.ts`, `mobile-shell.component.ts`, `notion.scss`, and `mobile.scss`. No React inside the shell.
- **Overlays:** the palette, slash menu, drawer and "…" menus stay first-party Angular overlays. The app already traps focus in these dialogs. `@angular/cdk` is not a dependency and is not added for this track.
- **Editor:** Tiptap 3. Extend the existing gutter and slash menu. Do not add BlockNote.
- **Icons:** `lucide` through `app-icon`. **Emoji:** native. **Drag:** the explorer's HTML5 drag on web; the mobile shell's long-press stays.
- **Mobile plugins already installed:** `@capacitor/keyboard`, `@capacitor/app`, `@capacitor/status-bar`, `@capacitor/haptics`. N5 and N7 call them. No new native plugin.

### PR #63

[#63](https://github.com/JayeshBhangale2001/trip-planner/pull/63) ("Add shadcn UI foundation for React apps and components") is still open. Its head is `1365c6c`, based on `119ca02`, which is before Fitness Pal. The PR description says not to merge it automatically. It adds Radix/shadcn primitives for **React** apps and a gallery at `/design/components`.

**This track does not merge or rebase #63.**

- The Notion chrome is the Angular shell. Putting Radix in that shell mixes two component systems for dialogs the shell already has.
- Rebasing #63 onto current `main` collides with Fitness Pal, which already renders its own primitives inside `#fitness-pal` (`app/fitness/ui/primitives.ts`) with Tailwind preflight off. Landing #63 in the middle of this UI track would also overlap the other agent editing MCP server code.
- Fitness Pal can keep those local primitives. A later, separate review can still land #63 for React apps. It is not a dependency of N1–N7.

## Milestones

One PR each, in order. Each PR rebases onto `main` before merge (another agent is adding MCP App widget cards on the server; do not edit MCP tool definitions, handlers, or the tool catalog). Each implementation PR includes before/after screenshots at desktop width and 360×800, updates the tests it moves, and merges only when the `checks` job and the `apk` job are green. Re-run `apk` when Maven Central returns 429. Do not print tokens.

### N1 — Web shell

**Mockup:** [w1-home.png](notion-ui-mockups/w1-home.png) (sidebar, top bar, and a normal page column). The Fitness Pal body in that picture is N6.

**Scope**

- Rebuild the desktop sidebar sections in `workspace.component.ts` and restyle `explorer.component.ts`: vault header, Search / Home / Inbox, Favorites, grouped tree, Apps, Settings / Trash.
- Remove the two tool-icon rows. Graph, mind map, daily note, focus mode, and the installers move into the command list and the Apps "…" menu so they stay reachable.
- Add the 45 px top bar. Move Read / Visual / Source (`app-file-mode`) into that bar. The persistent Insert button stays visible until N2, because the phone editor and the slash-menu tests share it; the rest of `.page-tools` is hidden. Graph, mind map, focus mode, and the formatting toggle live in "…".
- Home column when no file tab is active: recents (existing `recentFiles`) and favorites. Single-tab notes hide the tab strip.
- Inbox panel lists due reminders. Mention and app-notice rows can be empty states until N7 fills them, but the badge counts whatever is already available.
- Trash panel lists recoverable files using the existing API.

**Acceptance**

- At 1440 and at a width that still uses the desktop shell: the sidebar matches the section order above, the tool-icon rows are gone, and Read / Visual / Source sits in the top bar. The Insert button remains at the top of the editor until N2.
- Search, Home, a favorite, a nested page, Settings, and Trash are keyboard reachable. `Ctrl+Shift+B` still collapses the sidebar. `Ctrl+\` still splits.
- Existing production browser tests that opened a file, switched Read/Visual/Source, or used the explorer still pass, with selectors updated where the control moved.
- No MCP file changes. Welcome vault files are not rewritten.

### N2 — Page header and blocks

**Mockup:** [w2-slash-menu.png](notion-ui-mockups/w2-slash-menu.png), and the cover/icon/title of [w1-home.png](notion-ui-mockups/w1-home.png).

**Scope**

- `page-appearance` spacing: cover, overlapping icon, title size, hover actions.
- Gutter and selection toolbar restyle in `visual-page` to the labels in [Components](#components). Behaviour of drag, turn-into, and markdown shortcuts stays.
- Slash menu groups: Basic blocks, Mindspace, Media, Advanced. Mindspace entries insert a page link to the app page or the existing database/graph/canvas command. They do not mount the live app (that is N6).

**Acceptance**

- A Welcome-vault note shows the cover/icon/title spacing at desktop and 360×800.
- Typing `/` filters the catalog, arrows move, Enter inserts, Esc closes. The Mindspace group is visible before filtering.
- Selecting text shows the floating toolbar. Source mode still round-trips the note.
- `page-editor` and slash unit tests updated for the group labels.

### N3 — Command palette

**Mockup:** [w4-command-palette.png](notion-ui-mockups/w4-command-palette.png), with the footer **Ctrl ↵**.

**Scope**

- `palette.component.ts`: two panes, best matches then actions, preview of the highlighted page (title, path, first plaintext lines; no HTML execution).
- Actions: New page, Open app (lists installed apps), Switch vault, Toggle dark mode.
- `Ctrl+K` opens it outside text fields. `Ctrl+P` unchanged. Recent pages are the same list Home uses.

**Acceptance**

- `Ctrl+P` and the sidebar Search button open the palette. Arrow keys move the highlight and the preview together. Enter opens the result. Esc closes and returns focus.
- Toggle dark mode flips `data-theme` and persists. Switch vault uses the existing switcher API.
- Palette unit or browser coverage for an empty query, a miss, and a keyboard open. Phone width does not show this dialog (the mobile search screen is N4/N5).

### N4 — Mobile Home and bottom bar

**Mockup:** [m1-home.png](notion-ui-mockups/m1-home.png).

**Scope**

- `mobile-shell`: bottom bar Home / Search / Inbox / New. Remove Settings from the bar and remove the floating "+".
- Home: vault chip, Home title, horizontal Recents cards, Favorites, grouped Pages tree.
- New creates a page (the existing new-page sheet).

**Acceptance**

- At 360×800 the four bar items are visible, at least 44 px tall, and Home shows Recents, Favorites, and the tree.
- Opening a recent card opens that page. New creates a note and opens it.
- `e2e/mobile.spec.ts` updated for the bar (Settings is no longer a bar item). Desktop workspace is unchanged at ≥768 px in a browser.

### N5 — Mobile page, drawer, and keyboard toolbar

**Mockups:** [m2-page-edit.png](notion-ui-mockups/m2-page-edit.png), [m3-drawer.png](notion-ui-mockups/m3-drawer.png), [m5-search.png](notion-ui-mockups/m5-search.png).

**Scope**

- Page top bar: back, parent crumb, star, "…".
- Drawer from the left edge and from the vault name, with the contents in [Mobile](#mobile-and-apk-360800). Compose creates a page.
- Search screen with filter chips and recent searches.
- Formatting toolbar above the keyboard while Visual editing. Hide it in Read and in Source. Hardware Back order: sheet, drawer, page history, exit.

**Acceptance**

- 360×800: drawer opens and closes, search chips filter, the page top bar shows the parent, and the keyboard toolbar's buttons fire the same editor commands as the desktop selection toolbar (B, I, list, to-do, undo).
- Android Back handling is covered by the existing back-button unit path plus a browser check that the in-app back control pops history before leaving Home.
- Capacitor Keyboard listeners are registered only in the native shell so the browser tests do not need a keyboard plugin.

### N6 — Apps in pages

**Mockups:** [w3-fitness-pal-embedded.png](notion-ui-mockups/w3-fitness-pal-embedded.png) (breadcrumb **Apps / Fitness Pal**), [m4-fitness-pal.png](notion-ui-mockups/m4-fitness-pal.png) (do not copy the 50 g fat label).

**Scope**

- Stop `shell.component.ts` from replacing the workspace when an app is installed. Root route opens Home.
- Recognize `mindspace-app` front matter and render Fitness Pal or the composition host under the compact header, web and mobile.
- Sidebar Apps section opens those pages. Embed card with Open, inserted from the Mindspace slash group.
- A trip note can link child pages and the Trip Planner card. No new trip data model.

**Acceptance**

- With the synthetic Fitness Pal fixture, desktop shows the shell sidebar plus the app and its tab bar. At 360×800 the app tab bar replaces the Mindspace bottom bar, and Back returns Home with the Mindspace bar restored.
- A note that only embeds the card does not mount the diary. Opening the card does.
- `e2e/fitness-pal.spec.ts` and diary/composition specs updated so they still reach the app through the page instead of the shell takeover. App MCP tools are untouched.

### N7 — Dark mode and polish

**Mockup:** [w1-home-dark.png](notion-ui-mockups/w1-home-dark.png).

**Scope**

- Token pass in `notion.scss` for the table in [Dark mode](#dark-mode). System / light / dark in Settings. Status bar colour follows the theme in Capacitor.
- Empty states: no favorites, empty inbox, empty trash, empty vault, no search hits. Copy is short and names the next action.
- Inbox badge includes mentions and app notices as decided above.
- Pass over 1440 and 360×800 for the shell, a page, search, and Fitness Pal. Fix overflow, focus rings, and contrast on the new chrome only.

**Acceptance**

- Dark screenshots of Home (web) and Home (360×800) match the palette. System theme follows `prefers-color-scheme` until the user picks Light or Dark.
- Empty inbox and empty favorites render without console errors.
- Production browser suite and the APK job are green on the final head.

## Out of scope

- MCP tool schemas, handlers, catalogs, and the in-flight MCP Apps widget cards.
- Rewriting live vaults, or putting real personal data in screenshots or fixtures.
- Collaboration, Notion accounts, paid icon sets, BlockNote, or merging #63.
- Replacing the Angular shell with React. Hiding the old Gym and diary installers permanently (they move off the ribbon but remain commands).
- Pixel-matching the generator's photographs, the M4 fat typo, the W3 breadcrumb slip, or the W4 footer slip.

## Screenshot index

### Web

![W1 home](notion-ui-mockups/w1-home.png)

![W1 home, dark](notion-ui-mockups/w1-home-dark.png)

![W2 slash menu](notion-ui-mockups/w2-slash-menu.png)

![W3 Fitness Pal inside the shell](notion-ui-mockups/w3-fitness-pal-embedded.png)

![W4 command palette](notion-ui-mockups/w4-command-palette.png)

### Mobile

![M1 home](notion-ui-mockups/m1-home.png)

![M2 page edit](notion-ui-mockups/m2-page-edit.png)

![M3 drawer](notion-ui-mockups/m3-drawer.png)

![M4 Fitness Pal](notion-ui-mockups/m4-fitness-pal.png)

![M5 search](notion-ui-mockups/m5-search.png)
