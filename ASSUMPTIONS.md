# Assumptions

Decisions made while turning Trip Planner into Mosaic. The connected assistant at `https://trip-planner-fp1g.onrender.com/mcp` was left alone.

## Naming and deploy

- The product name in the UI, the browser title, the README, and the .NET `Product` metadata is **Mosaic**.
- Assembly names, namespaces, the Angular project name (`trip-planner-ui`), and the dist folder stay `TripPlanner` / `trip-planner-ui`. Renaming them would change the Docker copy path `dist/trip-planner-ui/browser` and the published DLL names.
- The Render service stays `trip-planner`. `render.yaml` is unchanged. The public URL and the Postgres database are unchanged.
- The MCP route stays `/mcp`. The server name stays `trip-planner`. The tool list and the server instructions are unchanged, so an assistant that is already connected keeps the same contract.
- Auth for trips is still the bearer token. The vault UI does not ask for it. Notes never go to the API.
- `npm run build` copies `samples/demo-vault` into `web/trip-planner-ui/public/` before `ng build`, because the Angular CLI refuses asset paths outside the project. That copy is gitignored. The Dockerfile copies `samples/` to `/samples` so the same relative path works in the image. The Render build command does not need a dashboard change: the image still runs `npm run build` inside the UI stage.

## Where notes live

- A writable vault uses `showDirectoryPicker` (Chrome and Edge) and writes with the File System Access API. Recent folders are stored in IndexedDB under the folder’s name. Two folders with the same name share one recent entry.
- “Try the demo vault” downloads `samples/demo-vault` into an in-memory copy. That copy is editable for the tab. Edits are not uploaded and disappear on refresh. The server files stay read-only.
- A `.zip` and a folder upload (`webkitdirectory`) open read-only. The browser can read those files and cannot write them back.
- Browsers without `showDirectoryPicker` get an explicit message and the read-only options. There is no Firefox or Safari polyfill.
- `.git` and `node_modules` are skipped when listing a folder. `.obsidian` is kept.

## Markdown

- Rendering uses `marked` (GFM tables, task lists, fenced code) plus a preprocessor for wikilinks, embeds, and callouts.
- Raw HTML in a note is escaped.
- Frontmatter is a small YAML subset: scalars, flow lists, and one-level block lists. Nested maps are not parsed. Saving properties rewrites the frontmatter from that subset.
- Wikilink resolution is case-insensitive. A target with `/` is tried as that path first (or that path plus `.md` / `.canvas` / `.txt`). If that file is missing, the basename is resolved anywhere in the vault and the shortest path wins. An exact path still wins when both copies exist, so a canvas crop is preferred over the note photo of the same name. `[[Day 1]]` opens `Days/Day 1.md`.
- A missing `[[Note]]` is created at that path when the vault is writable (`folder/Note` becomes `folder/Note.md`). Image targets are not created as notes. New-file location is the path written in the link, not “same folder as the current note”.
- `[[Note#Heading|alias]]`, `[[Note|alias]]`, and `![[image.jpg|300]]` / `|300x200` are supported. Block ids (`#^id`) are parsed and ignored when embedding.
- Note embeds render one level of the target section and stop if the note embeds itself.
- Callouts (`> [!tip]`, `[!warning]-`, and the other common types) are foldable in the view. The folded flag is not written back to the file.
- Task toggles rewrite `- [ ]`, `* [ ]`, and `+ [ ]`, including inside callouts. Numbered task lists are left alone.
- The editor is CodeMirror 6. Live preview hides hashes, `**bold**`, wikilinks, images, and checkboxes on lines the cursor is not on. Reading mode is the full render. Source mode is the raw buffer. Autosave waits 500ms.
- Enabled files in `.obsidian/appearance.json` → `enabledCssSnippets` are injected as `<style>` tags. The sample snippet is applied, which is why the canvas background follows `.theme-light` / `.theme-dark`. Mosaic does not load Obsidian theme plugins. Light and dark are Mosaic’s own themes, remembered in `localStorage`.

## Canvas

- `.canvas` files are JSON Canvas 1.0. Unknown node types fail the parse. Extra fields are dropped on save. Missing `toEnd` is drawn as an arrow, which is the spec default, and is not written back until the edge is edited.
- The board opens at 100% zoom on the top-left, which is the size the Trip Board cards were drawn at (a day card is about 960×370 screen pixels). Fit still zooms out to the whole board. Text, file, link, and group nodes can be added, moved, resized, recolored, and deleted. Edges are drawn from the ports on a selected node. Text is edited by double-click. Saves go back to the `.canvas` file.
- File nodes that are images fill the card with `object-fit: cover`. Missing images are a labeled placeholder. File nodes that are markdown render as a preview. The demo vault includes the note photos and the `Attachments/canvas/` crops, downscaled to 900px.
- Below 50% zoom, text cards show only their first line. At 100% and closer, full markdown is rendered for cards in and near the viewport, so about 130 nodes stay cheap while you pan. Group labels are pills on the top border. Edge labels and strokes are sized in canvas pixels, so at 100% they read as coloured labelled connectors.
- Not in this canvas: multi-select, alignment tools, presentation mode, or the Obsidian canvas’s edge-routing options beyond a cubic between the two sides.

## Search, graph, and chrome

- Quick switcher (Ctrl/Cmd+O) is a fuzzy match on file names. Vault search (Ctrl/Cmd+Shift+F) requires every word to occur in the path or the text. Canvas files are searched through their text nodes. The index is rebuilt in the browser from the files already loaded.
- The graph is a small force layout of notes and wikilinks. Image embeds are not edges. Unresolved notes are faded nodes. There are no graph filters. The local graph is the open note and its neighbors.
- Two panes side by side. Each pane has tabs. Open tabs are remembered in `sessionStorage` for the vault name.
- The command palette is Ctrl/Cmd+P.

## What is not Obsidian

No plugins, no sync, no graph filters, no daily notes, no templates, no properties types beyond the YAML subset, no PDF or audio embeds, no mobile app, and no editing of a zip in place. Trip plans remain the existing server-backed module under Trips.
