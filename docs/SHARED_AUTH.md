# Shared sign-in and vault access

## Decisions

- Tandem and Mindspace share one account directory. The existing Tandem Identity database preserves account IDs, email verification, and workspace memberships.
- The shared service runs as a separate deployment in Tandem's auth-only mode. Tandem can keep the same public login routes by forwarding them to the service. Mindspace uses its own `Mindspace.Clients` token audience and its own refresh family. Backends never accept an access or refresh token for the other app.
- Mindspace provisions an empty personal vault after an account verifies its email and opens Mindspace. A vault has a stable route key and a separate display name. Two accounts can choose the same display name.
- Owners can share their personal or additional vaults. Viewers can read and export. Editors can also change files. Only owners can rename or delete a vault, invite people, or revoke access. Existing legacy vaults and server-token access stay in their original partition.
- Invitations expire after seven days, are tied to the recipient's verified account email, and are stored as hashes. The owner copies the code and the recipient enters it under **Manage vaults → Join shared vault**. An accepted code cannot restore revoked membership.

## Enable in a staging environment

1. Deploy a separate instance of the Tandem API image with `SharedAuth__ServiceMode=true` and `SharedAuth__EnableMindspace=true`. Use the existing Tandem Identity database and Tandem JWT issuer, audience and signing secret. Configure the existing OTP email provider. The auth service maps only health and authentication routes.
2. Optionally set `SharedAuth__BaseUrl` on the normal Tandem API deployment to the auth service HTTPS origin. Keep its JWT validation settings aligned with the auth service. Existing web and Android clients can keep using the same Tandem API routes.
3. Set `SharedAuth__BaseUrl` on the Mindspace API to the same HTTPS origin. Mindspace validates its audience through the auth service and needs no Tandem signing secret. Account sign-in appears on the Mindspace setup screens when the service is configured.
4. Verify signup and email confirmation, sign-in, restart and refresh, and sign-out in each app. Sign in to Mindspace as two accounts and verify personal isolation, sharing and revocation before enabling access in production.

Mindspace account sign-in uses the existing email or phone/password and verification flow. A desktop or mobile browser opens account sign-in from the Mindspace server's own origin. The browser keeps the access token in memory and the refresh token in a Secure, HttpOnly same-site cookie. The installed Android app binds its refresh token to the selected server and uses the Android keystore.

To share content from an existing server-token vault, export it under the original token and import the archive into an account-owned vault before sharing. Existing notes are never moved into an account automatically.


### Slow or waking account services

Mindspace waits up to 90 seconds for a shared-auth response instead of cutting login off at 20 seconds. `SharedAuth__TimeoutSeconds` can tune this between 10 and 180 seconds. Account POSTs are not automatically retried: this avoids duplicating verification emails, sessions or single-use refresh exchanges. A failed request records only the operation and failure category/status, never credentials, tokens or response bodies. Caller cancellation is still respected. The sign-in screen shows a wait hint while the request is pending.
