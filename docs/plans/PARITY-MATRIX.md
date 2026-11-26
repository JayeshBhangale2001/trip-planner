# Shell parity matrix

This matrix is the gate before any React shell replacement. The current shell stays the Angular shell in `web/mindspace-ui/src/app/mindspace/shell.component.ts`. A row is evidence only when a test or workflow named here passes on `main`. Physical-device checks are not claimed.

## Routes

| Contract | Current behavior | Evidence on main | Gap |
|---|---|---|---|
| Home | `/` loads the shell. | Production Playwright starts at `/` in the specs listed below. | None recorded for the empty path. |
| Vault file | `/v/{vault}` and `/v/{vault}/{path}` load the same shell. The server maps `/v/{**rest}` to the SPA. | `app.routes.ts` `vaultMatcher`. File opens in the production specs. | A direct refresh of a nested file is covered by the specs that navigate after sign-in, not by a dedicated deep-link matrix. |
| Connections | `/connect/chatgpt` and `/settings/connections` load the ChatGPT connection page. | Route table only. | No production spec opens these routes. |
| Unknown path | `**` redirects to `/`. | Route table only. | No production spec asserts the redirect. |

## Auth

| Contract | Current behavior | Evidence on main | Gap |
|---|---|---|---|
| Signed-out home | The shell offers a server token and email sign-in. | Production specs click "Use a server token" or "Sign in with email". | Account switching in one browser profile is not a dedicated spec. |
| Server token | A token opens the named server vault. | Vault index, commands, calculation, and containment specs. | A rejected token is not in the production list. |
| Account session | Email sign-in sets an account session and a personal vault. | Mocked account sign-in is exercised by reminder and connector production specs. | Live identity-service availability and same-profile account switching remain separate checks. |
| MCP OAuth | The OAuth metadata, code exchange, and tool list are tested in `OAuthConnectionTests`. | Backend suite. | The browser connection pages are not in the production list. |

## Vault

| Contract | Current behavior | Evidence on main | Gap |
|---|---|---|---|
| Open and switch | The switcher lists vaults and opens one. | `vault-index.spec.ts` and `vault-commands.spec.ts`. | Cross-account leakage is a backend test, not a browser spec. |
| Revision | Saves send the expected revision. A stale revision does not overwrite. | Command and document specs, plus backend command tests. | Offline queued drafts are not implemented. |
| Trash | File trash and restore keep the public id. | `vault-commands.spec.ts` and `CommandTests`. | Block trash inside a document still uses the in-file receipt. |
| Export | Zip export includes vault files and `mindspace-identity.json`. | Backend identity tests. | A browser export round-trip is not in the production list. |

## Editor

| Contract | Current behavior | Evidence on main | Gap |
|---|---|---|---|
| Connected page | Read mode, formulas, buttons, HTML, and restricted components render without ambient network. | `connected-documents.spec.ts` at desktop and 360×800. | Custom JSX stays closed. |
| Markdown promotion | Mermaid and valid Excalidraw promote. Invalid scenes stay source. | `markdown-promotion.spec.ts`. | Actions and components are not reconstructed from portable Markdown. |
| Database | Table, form, Community grid, visible-row selection and typed bulk preview/apply/retry/undo. Compound AND/OR filters are saved on the view. | `connected-documents.spec.ts`, including the 10,000-row Community check. | Pivot, grouping, server-side rows, and Excel stay unlicensed. |
| Calculations | Formula is the default. The isolated preview does not write the vault. | `calculation-preview.spec.ts` and `CalculationTests`. | `new Date()` is not a supported clock. |
| Containment | The probe iframe cannot read the parent token. | `component-containment.spec.ts`. | An iframe is not a capability bridge. |

## Android

| Contract | Current behavior | Evidence on main | Gap |
|---|---|---|---|
| APK build | `.github/workflows/android-apk.yml` builds a debug APK after the checks job. | The workflow on `main`. The #36 push failed in backend tests; #38 contains that timeout. | A physical device or emulator install is not part of CI. |
| Narrow layout | Production specs set 360×800. | The same specs as the editor rows. | Capacitor keyboard and notification delivery are not exercised by those specs. |

## Production spec list on this commit

`playwright.production.config.ts` runs: `content-documents`, `audit-regressions`, `reading-mode`, `connected-documents`, `advanced-controls`, `formula-diagnostics`, `markdown-promotion`, `vault-index`, `vault-commands`, `js-prototype`, `calculation-preview`, `component-containment`, `component-catalog`, `database-selection`, `database-bulk-edit`, `reminders`, and `connector-credential`.

## Gate

The React shell in M11.3 stays closed. Replacing `shell.component.ts` needs this matrix to stay accurate for the routes, auth, vault open, and editor surfaces above, including the 360×800 production specs and a green Android APK job. Offline draft durability in M11.2 is not implemented.
