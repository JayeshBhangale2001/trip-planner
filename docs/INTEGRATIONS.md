# External integrations and connector credentials

Sign in with a Mindspace account and open **Connectors** in the vault switcher.
This release ships one versioned, local **mock** connector (contract v1). It is
the test harness that proves the credential, authorization and rate-limit
contract before any production account is connected. No live email, message or
third-party account is connected by this slice, and the mock adapter never
sends anything outside the Mindspace server.

## Mock connector contract v1

`GET /api/connectors` (and the MCP `list_connectors` tool) returns the declared
contract for the signed-in account:

| Capability | Kind | Effect | Authorization |
| --- | --- | --- | --- |
| `health` | read | local | none |
| `count-secret` | action | local | none |
| `send-test` | action | external | explicit per-user grant required |

- Version: `1`. Delivery: `local`. Declared triggers: none in v1 — automations
  do not invoke connectors yet.
- With no action, invoke defaults to `count-secret`, preserving the earlier
  mock behaviour.
- `send-test` returns the structured error code `authorization_required` until
  the account owner grants that action. After a grant it only records the
  intent locally and still sends nothing outside the server; the result says
  so explicitly. Revoking the grant makes later calls fail with
  `authorization_required` again.
- Invoke is rate limited to 30 calls per minute per account and action;
  excess calls return the structured error code `rate_limited` with a
  retry-after hint in the detail text.

REST surface: `POST /api/connectors/mock` saves the credential,
`POST /api/connectors/mock/invoke` runs an action (optional `action` body),
`POST /api/connectors/mock/grants` grants an external-effect action,
`DELETE /api/connectors/mock/grants/{action}` revokes one grant, and
`DELETE /api/connectors/mock` disconnects. MCP mirrors this with
`list_connectors`, `save_connector_credential`, `disconnect_connector` and
`invoke_mock_connector(action?)`; the MCP catalog size is unchanged (154
tools), only the connector tool descriptions and the invoke signature changed.

## Credentials, grants and secrets

- One credential per account and connector. It is encrypted server-side with
  ASP.NET Core Data Protection under the account subject, so another account
  cannot read, invoke or revoke it. Grants are likewise per account, per
  connector and per action.
- Saving a new secret replaces (rotates) the stored ciphertext; the old value
  is not kept. Disconnecting deletes the credential **and** revokes every
  grant for that connector.
- The secret itself never leaves the connector service: only its **length**
  crosses into capability handling. List and invoke results, MCP output, vault
  pages, component frames, formula inputs, exports and logs never contain the
  secret or its ciphertext. Credentials and grants are account records, not
  vault files, so vault ZIP/page exports do not include them.
- Granting and revoking require the `vault:write` scope, as does saving or
  disconnecting a credential. A read-only caller can list the contract but
  cannot change credentials or authorizations.

## Costs

The mock connector costs nothing: it makes no provider calls, needs no
third-party account and incurs no per-message or subscription charge. There
are no provider-specific prices to quote yet because no production adapter is
connected. A future real adapter must document its provider charges, free-tier
limits and the account that pays before it is enabled; nothing in this slice
can silently start a paid service.

## Limitations

- **Mock only.** `send-test` proves the authorization gate but delivers
  nothing anywhere. Real email/message adapters, a durable execution outbox
  and automation-to-connector wiring are later slices (M10.2 in the master
  plan); until then no external effect can actually leave the server.
- **No triggers in v1.** Triggers are declared as an empty list so a future
  contract version can add them without changing the list shape.
- **Rate limiting is per process.** The 30/minute budget is held in memory per
  server process, so it resets on restart and is not shared across scaled
  instances. It bounds accidental loops from one account; it is not a billing
  or abuse guarantee.
- **One local adapter shape.** Only the `mock` connector id is accepted;
  naming any other connector is rejected. Production adapters will need their
  own contract versions, scopes, error mapping and provider-specific limits.
- Invoke results report the secret length by design (the mock's observable
  effect). If a future adapter must not expose even that, its result type
  needs a narrower field set before launch.
