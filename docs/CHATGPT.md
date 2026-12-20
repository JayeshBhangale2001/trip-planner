# Per-user ChatGPT connections

Mindspace uses one Streamable HTTP endpoint (`https://<mindspace-host>/mcp`) for all accounts. Each user signs in and consents independently. There is no separate deployment or API key per user. The existing pre-registered ChatGPT client (`mindspace-chatgpt`) keeps working exactly as before; dynamically registered clients are additive and never replace it.

## Architecture

The existing shared account service remains the identity authority: signup, verification, login and account refresh are unchanged. Mindspace acts as a separate OAuth authorization server/resource server for delegated MCP access. It uses those validated account sessions only to identify the person granting consent. It does not store passwords, copy Tandem signing keys, or forward web-session tokens to ChatGPT.

Delegated codes and tokens are opaque random credentials. Only hashes are stored in the additive `OAuthGrants` table. Codes expire after five minutes and require S256 PKCE; access expires after fifteen minutes; refresh credentials rotate within a thirty-day maximum lifetime. Conditional database updates prevent concurrent reuse. Disconnect invalidates both access and refresh credentials immediately on subsequent requests. Refreshing invalidates the previous access token as well.

The delegation audience is the exact canonical MCP URL. The authorization and token requests must both include that `resource`. Delegated tokens are accepted only as an Authorization bearer header on `/mcp`; they cannot call website APIs, approve another grant, manage the shared account service, or become administrator tokens. Tandem tokens and existing `msk_` legacy server tokens retain their previous separate behavior.

## Configure and connect

1. Deploy the PR's backend and web assets together. Existing schema initialization creates the new table/indexes without rewriting vault files. Keep `SharedAuth__BaseUrl` configured to the existing account service.
2. Set `Mcp__OAuth__PublicUrl` to the canonical HTTPS Mindspace origin, without a path (for example `https://mindspace-vault.onrender.com`). Set `Mcp__OAuth__ClientId=mindspace-chatgpt` or a chosen stable client ID.
3. In ChatGPT's custom MCP/plugin connection settings, configure the deployed `/mcp` endpoint and OAuth authentication with that pre-registered client ID. The public client uses PKCE and no client secret. Copy the **exact callback URI displayed by ChatGPT** into `Mcp__OAuth__RedirectUris__0`; add further exact callbacks with `__1`, `__2`, etc. Never use wildcard redirects. Keep the same registered client ID while connections exist.
4. Discovery is served at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`. Unauthenticated MCP responses advertise the discovery location. The authorization response includes `iss` on success and user cancellation. This implementation supports pre-registered clients (select the pre-registered option in ChatGPT) and, additively, RFC 7591 dynamic client registration at `POST /oauth/register` (advertised as `registration_endpoint`) for MCP hosts that register themselves instead of accepting a pre-configured client ID, such as Wabi. CIMD is not supported.
4a. Dynamic registration stores public-client metadata only: exact HTTPS redirect URIs (1-5, no fragments or userinfo), scopes limited to a subset of `vault:read vault:write vault:manage`, grant types limited to `authorization_code`/`refresh_token`, response type `code`, and `token_endpoint_auth_method=none` with PKCE S256. No client secret is issued or stored. Registration by itself grants nothing: every connection still requires the signed-in user to approve scopes and vaults on the consent page, and an authorization request may not exceed the scope registered for that client. Set `Mcp__OAuth__DcrEnabled=false` to disable dynamic registration. No new Render secret is needed for it; `Mcp__OAuth__PublicUrl` (already required for OAuth) is the only prerequisite. To connect Wabi, add `https://<mindspace-host>/mcp` in Wabi, let it register, then complete Mindspace sign-in and consent in the browser Wabi opens.
5. Each person signs in through the existing Mindspace email/phone/password and verification UI, chooses approved vaults, and presses **Allow** for the connecting client (named from its registration, or ChatGPT for the pre-registered client). No vault is approved by default. Content changes and vault/sharing management are opt-in checkboxes, shown only if requested by the client. Users can switch accounts before consenting.
6. Disconnect from **Profile → Connected apps**, on web or Capacitor, or invoke `disconnect_current_connection`. A new connection requires consent again. Changing permissions or vault selection requires a new authorization flow; old grants are not silently expanded.

OAuth remains disabled until both the canonical public URL and redirect allowlist are configured. No production account connection or callback was fabricated during implementation. The final connection must be tested against the deployed host with a real account; browser tests use synthetic fixtures.

Official host requirements: https://developers.openai.com/plugins/build/auth

## Permissions

- `vault:read`: approved vaults, files, notes, canvases, databases, computed fields, snapshots, exports, profile and connection metadata.
- `vault:write`: change content in approved vaults, subject to the current owner/editor/viewer role. A viewer never becomes an editor by granting a write scope.
- `vault:manage`: create vaults and manage approved vaults/sharing where the account is an owner. New vaults explicitly created through this connection are added to its approved set. Accepting an invitation requires management scope but does **not** add the joined vault to the grant; reconnect and select it before access.

Every grant includes read scope. Write and management are independent. Sharing removal and role changes are checked by the same vault service on every request. A known but unapproved vault remains inaccessible even if the user owns it. Use stable `name` keys returned by `list_vaults`, not editable `displayName` values. Omission of `vault` selects the account's personal vault only when that vault was approved.

`get_profile` takes no account selector and returns the stable account subject, name and email from the validated connection. It declares `openai/profile`, a structured output schema and read-only annotations. Legacy server-token connections have no user profile.

## MCP coverage

Existing note/canvas tools remain. There are now **55 tools**, covering the server's user-facing data APIs:

| Feature | Tools / representation |
| --- | --- |
| Vault workspaces | `list_vaults`, `create_vault`, `rename_vault`, `delete_vault` |
| Pages, formatting, blocks, page icons/covers and linked database embeds | `read_note`, `create_note`, `write_note`, `append_to_note`, `edit_note`, `rename_note`, `delete_note`; preserve the normal Markdown/frontmatter format |
| Daily notes, search, tags and graph link data | `get_daily_note`, `search`, `list_tags`, `get_backlinks` |
| Canvas cards, edges, groups and layout | `read_canvas`, `write_canvas`, `add_canvas_nodes`, `add_canvas_edges`; full revision-checked JSON updates can change/remove any node or edge |
| Any file, image, attachment or folder | `read_file`, `write_file`, `move_file`, `delete_file`, `create_folder`, `import_files` |
| Synchronization and archives | `get_vault_snapshot`, `get_vault_changes`, `export_vault`, `import_vault_zip` |
| Database definitions, rows, properties, formulas, relations, rollups, templates and all eight view types | `read_database`, `create_database`, `write_database`, `update_database_item` |
| Calculated values, filters, sorts, saved views and CSV | `query_database`, `export_database_csv`, `import_database_csv`, `evaluate_formula`, `read_inline_fields` |
| Vault sharing | `list_vault_sharing`, `invite_vault_member`, `accept_vault_invitation`, `revoke_vault_invitation`, `remove_vault_member` |
| Personal page and date-property reminders | `list_reminders`, `save_reminder`, `dismiss_reminder`, `delete_reminder` |
| Account identity and connected apps | `get_profile`, `list_connections`, `disconnect_connection`, `disconnect_current_connection` |
| Legacy server administration | `list_server_tokens`, `create_server_token`, `revoke_server_token`; only an authenticated server administrator can use them |

MCP operates on saved content and account operations. It does not remote-control a particular browser's zoom, open tabs, pointer gestures, slash-menu focus or device-local theme settings. Credentials, email verification, password entry and initial consent stay in the real sign-in UI; they are not model tools.

Database tools validate and calculate using the exact pure TypeScript modules used by the editor. A generated CommonJS bundle is embedded in the backend and executed by Jint with no CLR access, filesystem or network. It has memory, statement, recursion and elapsed-time limits; formulas still pass through the bounded expression parser. No Node runtime is needed in production. `npm run sync:mcp` regenerates the bundle; `npm test` verifies it is current before running tests. Database query bounds are 50 database files / 4 MB source in one approved vault, 500 returned rows per page. Cell calculation failures appear as errors, not fabricated values.

### Database editing example

1. `create_database(path="Trips.database.json", name="Trips")`.
2. `read_database` to obtain IDs and `revision`.
3. `update_database_item(collection="properties", id="cost", item_json={"id":"cost","name":"Cost","type":"number"}, expected_revision=...)`.
4. Add a formula property with `type:"formula", formula:"prop(\"Cost\") * 2"`. Add rows with `values` keyed by property ID. Re-read revision after each successful update.
5. `query_database` returns raw rows plus evaluated cells/errors; `export_database_csv` uses the web editor's exporter, including spreadsheet-injection protection.

The complete schema is returned by `read_database`; use `write_database` for coordinated changes affecting multiple properties/views. An update requires the current revision; a missing expected revision is create-only, preventing accidental database replacement.

## Catalog refresh and protocol compatibility

The server registers all 55 tools for both legacy handshake clients and newer per-request clients. MCP SDK 2.4 negotiates the July 2026 protocol for `server/discover` clients. By default that SDK publishes natural array, scalar and boolean schemas for some return types; older handshake clients receive an object envelope instead. Mindspace now keeps the established object schema and `structuredContent.result` envelope consistent across both paths. Typed object responses such as `get_profile` remain at the top level.

The profile descriptor explicitly follows OpenAI's [profile contract](https://developers.openai.com/plugins/build/auth#implement-and-declare-your-profile-tool): a stable non-whitespace `id`, optional string display fields, no additional properties, read-only and closed-world annotations. Missing email is omitted and is not advertised as required or nullable.

If OAuth connects but **Refresh tools** fails, successful login alone does not prove that ChatGPT imported the catalog. Check the MCP client protocol as well as `initialize`, `server/discover`, `tools/list`, and actual calls; direct legacy `tools/list` tests miss protocol-dependent schemas. Server logs of a completed handler are not proof that ChatGPT accepted or enabled its result.

After deploying metadata changes, use **Refresh tools** on the existing plugin and inspect the resulting action list. Do not recreate accounts or widen OAuth permissions as a troubleshooting shortcut. Start a new web conversation, select the installed Mindspace entry from the `@` menu for the message, and ask it to call `get_profile` followed by `list_vaults`. If refresh still fails, collect ChatGPT's failing refresh response/error and the corresponding server timestamps; the server cannot inspect ChatGPT's saved action catalog. See OpenAI's [connection testing guide](https://developers.openai.com/plugins/deploy/connect-chatgpt).

## Inline cards

Tool results can render as MCP Apps cards inside ChatGPT. Enable them from [MCP Apps](MCP-APPS.md): developer mode, refresh tools, then call a Fitness Pal tool. Hosts that cannot draw a card, including personal Gemini, receive the same result as one line of text.

## Validation and deployment limits

The implementation was checked with 297 frontend tests, 35 backend tests and a full 63-test Playwright suite plus a final nine-test OAuth pass (including the added saved-server regression) at desktop/phone layouts, including sign-in, consent downgrading, cancellation, connection revocation, unsaved-edit preservation and existing editor/database/canvas regressions. Production build and Capacitor sync pass. Android CI is recorded in the PR.

Delegations are independent of a browser login/logout. Their account name/email are the verified identity captured at consent; reconnect to update those labels. Directory-wide account deletion/disable events are not currently propagated from the external shared-auth service to Mindspace grants. An operator must revoke affected grants as part of account offboarding; a future shared-auth revocation hook can automate that. This PR does not assert that production ChatGPT linking or native device interaction was tested.

The browser regression suite also exposed a canvas connector toolbar whose real wrapped height could exceed its fixed positioning estimate. Its position now follows measured dimensions. The connector test waits for rendered geometry and dismisses prior controls before clicking an edge they cover; hit-target, focus, editing, zoom and persistence assertions remain.


## Connected native pages

The MCP catalog includes `get_document_capabilities`, `create_document`, `read_document`, `write_document`, `edit_document_blocks`, `run_document_action` and `export_document_markdown`. Native files end in `.mindpage.json`. Read first; retain revisions for edits and stable idempotency keys for action retries. Defining an action/component does not execute it. Existing database tools configure all eight views, saved layouts and document/button columns. See [connected documents](connected-documents/README.md) for the shared schema, HTML binding attributes, restricted JSX tags and scope/recovery rules.
