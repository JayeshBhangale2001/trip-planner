# MCP Apps cards

Mindspace returns a visual card with every MCP tool result. The card is an MCP Apps `ui://` HTML resource. The same call also returns one line of text, so a host that cannot draw a widget still has a usable answer.

Example text: `Logged Paneer 120 g, 318 kcal, 1,240 of 2,000 left today`.

## What each host reads

| Host | Tool metadata | Resource MIME type |
| --- | --- | --- |
| ChatGPT | `_meta["openai/outputTemplate"]` | `text/html+skybridge` |
| Claude, Gemini Enterprise, other MCP Apps hosts | `_meta.ui.resourceUri` | `text/html;profile=mcp-app` |

Both URIs serve the same HTML. The server also advertises the `io.modelcontextprotocol/ui` extension.

Personal Gemini does not render widgets yet. It shows the one-line text fallback. Gemini Enterprise can render the MCP Apps resource when the extension is enabled for the connector.

## Cards

Fitness Pal tools have their own cards, styled after the [Fitness Pal mockups](plans/fitness-pal-mockups/):

| Tool | Card |
| --- | --- |
| `log_food` | Logged foods, calorie ring, macros, and Undo. An ambiguous result shows choice buttons and writes nothing. |
| `search_foods` | Matching foods and a serving |
| `get_day_summary` | Remaining ring, macro bars, meals, and exercise |
| `set_goals` | Calorie and macro targets |
| `log_weight` | Latest kilograms and a trend line |
| `log_water` | Millilitres and glasses |
| `log_exercise` | Activity, minutes, and a note that exercise calories stay out of the food budget |
| `undo_last_fitness_write` | Confirmation that the write was reversed |
| `log_recipe`, `init_fitness_pal`, `update_diary_entry`, `delete_diary_entry`, `create_custom_food` | A short confirmation for that write |

Undo and a food choice call back through `window.openai.callTool` when ChatGPT provides it, and through the MCP Apps `tools/call` bridge otherwise.

Every other Mindspace tool uses one shared card: a status, up to six plain fields, and a link that opens the Mindspace web app. The link origin is `Mcp:OAuth:PublicUrl` when configured.

Cards use inline CSS and JavaScript only. There is no CDN and no paid chart library. Light and dark follow the host theme, then the device theme. The layout is meant to stay readable at 360px wide.

`?sample=1` on a widget file draws synthetic preview data for screenshots. Production hosts pass the real tool result and do not use that query.

## Turn the cards on in ChatGPT

1. Deploy this server and set `Mcp__OAuth__PublicUrl` to the public HTTPS origin, as in [Per-user ChatGPT connections](CHATGPT.md).
2. In ChatGPT, open **Settings → Apps → Advanced settings** and turn on **Developer mode**.
3. Add or refresh the Mindspace connector at `https://<your-host>/mcp`. Use **Refresh tools** on an existing connector so ChatGPT picks up `openai/outputTemplate`.
4. Start a new chat, select Mindspace, and ask it to log food or read today's summary. The reply should show the card. If the host only prints the one-line sentence, the connector has not loaded the UI resource yet: refresh tools and try a new chat.

Claude and Gemini Enterprise use the same `/mcp` endpoint. Their connector must negotiate the MCP Apps UI extension. Personal Gemini stays on the text line until that product renders widgets.
