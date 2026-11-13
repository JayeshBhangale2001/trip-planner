# Roadmap

The MVP is a personal trip workspace: Postgres, a REST API, a Streamable HTTP MCP server, live updates, and an Angular UI served by the same process. The items below are in the product spec and are intentionally not in this version.

## Next: sign-in for people, not just tokens

The web UI currently accepts the admin bearer token and stores it in `localStorage`. Personal access tokens are the way assistants connect.

The spec's auth design, left as the next solid step rather than a half-wired prototype:

1. Google sign-in for the web UI, with an httpOnly session cookie.
2. An embedded OAuth 2.1 authorization server (OpenIddict) on the same app.
3. Protected resource metadata at `/.well-known/oauth-protected-resource` (RFC 9728), so MCP clients can discover the issuer.
4. Authorization Code + PKCE S256 only. Access tokens are JWTs with `aud` set to `https://<host>/mcp`.
5. Client ID metadata documents (CIMD) as the preferred registration method, with dynamic client registration (RFC 7591) as a fallback. OpenIddict does not ship DCR; that endpoint would be custom, rate-limited, and cleaned up because some clients register a new client on every connection.
6. A consent screen that names the assistant and the scopes (`trips:read`, `trips:write`).
7. Keep personal access tokens for clients that only support a static bearer header (curl, the MCP Inspector, and some Grok connectors).

## Later, from the spec

- **Stays** as their own records (check-in, meal plan, booking status), separate from the overnight city on a day.
- **Budget lines, expenses, and settle-up.** Amounts in INR.
- **Polls and votes** for the group. Assistants do not vote.
- **Members, roles, and share links** (owner, editor, commenter, viewer).
- **Documents.** Upload operator PDFs to object storage, extract a draft quote with a confidence score, and let a person confirm it.
- **Quote comparison** that normalises price per person, coverage of the planned stops, and missing inclusions.
- **Templates and clone**, including a date shift.
- **Export** to a single HTML file, Markdown, and PDF.
- **MCP resources and prompts** (`trip://{id}/summary.md`, `research_trip`, `review_my_edits`).
- **On-trip mode.** A "today" view, stop status, and a read-only offline cache.
- **Full-text search** with `tsvector` and `pg_trgm`, instead of the current `contains` search.
- **History restore** from the change log, drag-and-drop stop order, and an explicit merge dialog when `If-Match` fails.
- **Rate limits, OpenTelemetry, and backups** beyond what Render provides on a paid Postgres plan.

## Product rules that stay

- Operator tour packages are the plan. The app does not suggest trains or buses.
- A field a person edits is pinned. An assistant write to that field becomes a pending suggestion.
- Google Maps direction links hold at most 10 stops. The next part starts where the previous part ended.
