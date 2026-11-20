# Content maps and interactive documents

HTML files open as sandboxed interactive snapshots on desktop and Android. Native `.excalidraw` scenes open the drawing editor; unknown attachments offer a download instead of an empty Markdown editor.

Mind maps include tables and records from native database embeds. Embed a saved view with `![[Workouts.database.json#view:VIEW_ID]]`. Click a node to inspect its section, table prescription or record with linked instructions. Explicit links and Open source navigate. Maps retain their zoom and folded branches while a card is open.

Save map writes a separate `.mindmap.json` file. Its sources include revision and digest stamps; an outdated AI/curated proposal must be rebuilt before saving. Derived table/database nodes are read-only with respect to source editing.

The native Excalidraw editor autosaves through the normal revision-checked vault driver. Import Mermaid adds editable shapes. Fonts are shipped with the web build and APK. No collaboration service is used. The backend's bounded Node helper converts Mermaid for MCP callers; it has one concurrent conversion slot, a 20-second deadline, a 192 MB heap cap and a 32 KB source limit.

## Optional AI

Open AI map in a server-account mind map to configure your own OpenAI key. The key is entered privately, encrypted at rest, and never returned to the browser or MCP. Generation sends selected content to OpenAI, uses `gpt-6-luna` with `store:false`, and shows a proposal before Apply saves a new map. It never rewrites source notes.

Operators must configure `AI_MASTER_KEY` to a persistent base64-encoded 32-byte cryptographic key. Losing or rotating this key makes existing stored user keys unreadable; users must re-enter them. Do not commit or log it. Local maps and drawing tools work without AI configuration.

Daily limits are per authenticated subject and UTC date: 20 attempts, including provider failures; no automatic retries. Requests are capped at 24,000 selected content characters, 8,192 output tokens and 100 map nodes.

## REST and MCP

REST uses existing account authentication: POST `/api/maps/build`, `/api/maps/suggest`, `/api/maps/save`, `/api/diagrams/convert`; GET/PUT `/api/ai/settings`. Delegated OAuth tokens remain valid only at `/mcp`.

MCP adds `build_mind_map`, `read_mind_map`, `write_mind_map`, `suggest_mind_map`, `read_drawing`, `write_drawing`, `convert_mermaid`, `get_ai_settings`, `set_ai_preferences`. ChatGPT can also curate locally built maps directly, without using the in-app AI provider. All file access and source validation remain within the approved vault; updates use expected revisions.

Create a blank drawing with **New drawing** in the desktop workspace tools/command palette or the mobile **New** sheet. In a drawing, **Import Mermaid** adds shapes; **Save drawing** retries a retained failed draft.

For revision-safe content maintenance, MCP `import_files` accepts optional `expected_revision` on each entry. HTTP bulk items accept `expectedRevision`. With overwrite mode, a stale file fails individually and stays intact while independent matching revisions can save. Use `0` for new paths. This allows linked documentation batches to refresh without silently replacing a concurrent user edit.

Map build/validation reuse parsed databases and precompute identical UTF-16 source digests in the host. Their isolated interpreter budget is 64 MB, four million statements and six seconds; formula/database operations retain the existing 32 MB, two million statements and three-second limits. The shared two-slot gate and source/node/record bounds still apply.
