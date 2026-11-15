# Assumptions

Decisions made while turning Mosaic into a lite vault with a server an assistant can edit. The owner was away, so these were chosen here and written down.

## Naming and deploy

- The product name stays **Mosaic**. The Render service stays `trip-planner` so the existing service updates in place. The public URL does not change.
- `ADMIN_TOKEN` keeps that name. Grok and any other client that already send `Authorization: Bearer <ADMIN_TOKEN>` keep working. Personal access tokens already stored in `PersonalAccessTokens` are kept. New tokens are still prefixed `tpk_` and last 90 days unless you pass `expiresInDays`.
- Old token scopes such as `trips:read,trips:write` are not checked anymore. A token that is unexpired and not revoked can read and write the vault. Only the admin token can mint or revoke tokens.
- The MCP path stays `/mcp`. The server name in the MCP handshake is `mosaic` (it was `trip-planner`). Clients should refresh their tool list. Trip tools are gone.
- Assembly and project names stay `TripPlanner.Api` and `trip-planner-ui` so the Docker entrypoint (`dotnet TripPlanner.Api.dll`) and the Angular dist path stay the same.
- Postgres stays. The free Render database is what survives a restart, because the disk is ephemeral. On each boot the app creates `Vaults`, `VaultFiles`, and `VaultChanges` if they are missing, and drops the trip tables (`Trips`, `Days`, `Stops`, `Places`, `RouteOptions`, `PackageQuotes`, `Links`, `Notes`, `Suggestions`, `Sources`, `ChangeLogs`, `IdempotencyRecords`). Trip rows are not converted into notes.
- The default vault is named **Mosaic**. Another name passed to the API or to a tool's `vault` argument creates a separate vault. The web settings screen can open one by name.
- A note or attachment is capped at 1.5 MB of text or 4 MB of bytes so one upload cannot fill the free database. Files over that cap are skipped on zip import.

## Server vault and the browser

- The first screen asks for the server token and stores it in `localStorage` as `mosaic-token`. The welcome copy calls it a server token. It is the same bearer token as `/mcp`.
- The web app polls `GET /api/vault/changes?since=` every 2.5 seconds. EventSource was not used, because it cannot set an `Authorization` header without putting the token in the query string.
- Saves send `If-Match` with the revision the editor loaded. A mismatch returns 409 and the bar offers **Reload** (take the server text) or **Keep mine** (overwrite). If you are not mid-edit, the open note or canvas is replaced from the server. MCP writes do not send `If-Match`, so the assistant's write wins until you choose Keep mine.
- “Open folder”, zip upload, and “Try the Welcome vault” stay as local modes. The Welcome vault in the browser is a memory copy. Edits there are not uploaded until you use “Copy this vault to the server”.
- “Himachal sample” opens `samples/demo-vault` in the tab only. It is not seeded into Postgres. The photos are the wrong size for the free database. Import a zip if you want those files on the server.
- The server seeds `samples/welcome-vault` into **Mosaic** only when that vault has no files. A later boot does not overwrite notes you or an assistant wrote.
- Daily notes use the UTC date and the path `Daily Notes/yyyy-MM-dd.md`. `{{date}}`, `{{time}}`, and `{{title}}` in `Templates/Daily.md` are replaced when the note is created. The web command uses the same path and the same placeholders.
- Rename on the server rewrites `[[wikilinks]]` outside code fences and `"file"` fields in canvas JSON. A bare `[[Note]]` becomes the new stem. A path link becomes the new path. The same idea already existed for local-folder renames and is unchanged there.

## Markdown, canvas, graph, mind map

- Rendering is `marked` plus a preprocessor for wikilinks, embeds, callouts, highlights (`==x==`), comments (`%% %%`), footnotes, and `$` / `$$` math via KaTeX. Mermaid is rendered in reading view after the HTML is on the page. Code blocks use highlight.js for a fixed set of languages (JavaScript, TypeScript, Python, CSS, HTML, JSON, Bash, YAML, Markdown, SQL).
- Raw HTML in a note is escaped.
- Frontmatter is the same small YAML subset as before: scalars, flow lists, and one-level block lists. `frontmatter_json` on the MCP write tools merges keys into that subset.
- Wikilink resolution is unchanged: case-insensitive, a path is preferred, otherwise the shortest basename wins. A missing `[[Note]]` is created when the vault is writable. Image targets are not created as notes.
- Callouts of the usual Obsidian types are foldable in the view. The folded flag is not written back.
- Live preview is CodeMirror 6 and still works line by line. The cursor line stays source. Other lines hide heading marks, wikilink markup, bold markers, images, and checkboxes. Tables, math, and Mermaid are fully rendered in reading view. Slash commands at the start of a line insert a heading, list, callout, code fence, math, Mermaid, or table.
- `Ctrl/Cmd+K` inserts a wikilink (`[[…]]`), which matches Obsidian when wikilinks are the default link style. `Ctrl/Cmd+B` and `Ctrl/Cmd+I` wrap the selection. `Ctrl/Cmd+E` toggles reading and editing. `Ctrl/Cmd+click` opens in a new tab.
- Canvas is JSON Canvas 1.0. Unknown node types are rejected. Pan, zoom, select, drag, resize, text cards, groups, link cards, and edges from the ports are kept. Text cards render Markdown. File cards show an image or a note preview. Not included: multi-select, alignment, presentation mode, or edge routing beyond a cubic between the two sides.
- The graph is a force layout with search, tags, attachments, orphans, unresolved notes, per-group hide, and sliders for node size, link distance, repel, and center force. Colour is by top-level folder, with fixed colours for tags, attachments, and unresolved notes. The local graph is the current note out to a depth of 1–3. Image embeds are edges only when Attachments is on.
- The mind map is this app's own collapsible left-to-right tree of headings and nested lists. It is not the markmap plugin and it does not write back to the note.
- Hovering an internal link shows a page preview of the target note. It is read-only, capped in height, and it does not include the editor. Unresolved links do not preview.

## What is deliberately not Obsidian

No sync plugin, no publish, no mobile app, no community plugins or theme store, no CSS snippet editor (enabled snippets in `.obsidian/appearance.json` are still injected), no PDF or audio embeds, no Excalidraw, no Bases, no vim mode, no stacked tabs, no multiple windows, no graph arrows or 3D view, no presentation mode, no unique-note or random-note commands, and no full file-recovery history. Properties are text fields over the YAML subset, not Obsidian's typed property widgets. Block references are parsed; heading embeds work; block embeds do not pull the block out. File recovery snapshots are not stored. A slash menu is only the insert list above, not Obsidian's full one.

The Himachal notebook remains a local sample. It is a travel notebook, not the old trip-planner module.
