/**
 * Shared shell contracts (M11).
 *
 * One small vocabulary for the desktop workspace, the mobile shell and
 * component hosts that ask a shell to open something:
 *
 * - Routes: vault deep links are `/v/<vault>/<file...>` with an optional
 *   `heading` (and mobile `edit=1`, app-page `appview=full`) query parameter.
 *   `parseVaultRoutePaths`
 *   is the single reader (used by the Angular matcher) and
 *   `buildVaultRoute` is the single writer (used by both shells), so deep
 *   links keep working whichever shell produced them.
 * - Open requests: graph notes, palette rows, in-document links and
 *   component hosts all describe "open this file" slightly differently.
 *   `normalizeOpenRequest` folds those shapes into `VaultOpenRequest`.
 * - Commands: `ShellCommand` is the intent vocabulary shared with the
 *   durable draft store (a pending write is a write-text command with a
 *   stable idempotency key and the revision it was based on).
 *
 * Extracting this vocabulary is not a shell rewrite: both shells keep
 * their own presentation, and the contracts only pin the shapes that
 * cross the shell boundary so hosts never depend on shell internals.
 */
export interface VaultRoute {
  vault: string;
  file: string;
}

/** Parse the segments of a `/v/<vault>/<file...>` deep link; null when it is not one. */
export function parseVaultRoutePaths(paths: readonly string[]): VaultRoute | null {
  if (paths.length < 2 || (paths[0] !== 'v' && paths[0] !== '/v')) return null;
  return { vault: paths[1], file: paths.slice(2).join('/') };
}

export interface VaultRouteBuild {
  commands: string[];
  queryParams: Record<string, string>;
}

/** Query parameter that opens an app page full-screen (`appview=full`). */
export const APP_VIEW_QUERY = 'appview';
export const APP_VIEW_FULL = 'full';

/** True when query params ask for the full-screen app view. */
export function isFullscreenAppQuery(get: (name: string) => string | null): boolean {
  return get(APP_VIEW_QUERY) === APP_VIEW_FULL;
}

/** Build the router commands (and query params) for a vault file route. */
export function buildVaultRoute(
  vault: string,
  path?: string | null,
  options: { heading?: string; edit?: boolean; appView?: string } = {}
): VaultRouteBuild {
  const segments = (path ?? '').split('/').filter(Boolean);
  const queryParams: Record<string, string> = {};
  if (options.edit) queryParams['edit'] = '1';
  if (options.heading) queryParams['heading'] = options.heading;
  if (options.appView) queryParams[APP_VIEW_QUERY] = options.appView;
  return { commands: ['/v', vault, ...segments], queryParams };
}

export interface VaultOpenRequest {
  path: string;
  heading?: string;
  edit?: boolean;
  newTab?: boolean;
  target?: string;
}

export type OpenRequestInput =
  | string
  | VaultOpenRequest
  | { target: string; path?: string; heading?: string; newTab?: boolean; edit?: boolean };

/**
 * Fold the shapes emitted by graph views ({path,newTab}), palette rows
 * (a bare path) and in-document links ({target,path?,heading?,newTab?})
 * into one open request. A bare `target` is kept as `target` and does
 * not become a path: link resolution stays the shells' job.
 */
export function normalizeOpenRequest(input: OpenRequestInput): VaultOpenRequest {
  if (typeof input === 'string') return { path: input };
  const request: VaultOpenRequest = { path: input.path ?? '' };
  if (typeof input.heading === 'string' && input.heading) request.heading = input.heading;
  if (input.edit) request.edit = true;
  if (input.newTab) request.newTab = true;
  if (typeof input.target === 'string' && input.target) request.target = input.target;
  return request;
}

/** Route commands for opening `request` inside `vault`. */
export function openRequestRoute(request: VaultOpenRequest, vault: string): VaultRouteBuild {
  return buildVaultRoute(vault, request.path, { heading: request.heading, edit: request.edit });
}

export type ShellCommand =
  | { type: 'open-file'; request: VaultOpenRequest }
  | { type: 'write-text'; path: string; text: string; expectedRevision?: number; idempotencyKey: string }
  | { type: 'discard-draft'; path: string };

/** Runtime guard for command shapes crossing a host boundary. */
export function isShellCommand(value: unknown): value is ShellCommand {
  if (!value || typeof value !== 'object') return false;
  const command = value as { type?: unknown; path?: unknown; text?: unknown; idempotencyKey?: unknown; request?: unknown };
  if (command.type === 'open-file') {
    return !!command.request && typeof command.request === 'object'
      && typeof (command.request as { path?: unknown }).path === 'string';
  }
  if (command.type === 'write-text') {
    return typeof command.path === 'string' && command.path.length > 0
      && typeof command.text === 'string'
      && typeof command.idempotencyKey === 'string' && command.idempotencyKey.length > 0;
  }
  if (command.type === 'discard-draft') return typeof command.path === 'string' && command.path.length > 0;
  return false;
}

/** The write-text command a durable draft replays on reconnect. */
export function draftWriteCommand(draft: {
  path: string;
  text: string;
  baseRevision: number;
  idempotencyKey: string;
}): ShellCommand {
  return {
    type: 'write-text',
    path: draft.path,
    text: draft.text,
    expectedRevision: draft.baseRevision,
    idempotencyKey: draft.idempotencyKey
  };
}
