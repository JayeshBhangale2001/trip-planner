import { safeVaultPath } from './database';

/**
 * Typed capability bridge protocol (M7 foundation).
 *
 * This validates the message channel only: source, session, kind, capability
 * IDs bound to approved page/table/row references, and asset references.
 * This file executes nothing. Server-side execution is wired separately for
 * `kind=read` (`POST /api/components/bridge/read`) and `kind=action`
 * (`POST /api/components/bridge/action`: page-bound stored actions only, with
 * an idempotency key; trash actions are rejected and need page confirmation)
 * `kind=query` (`POST /api/components/bridge/query`: table-bound bounded
 * text query over evaluated rows, read-only) and `kind=subscribe`
 * (`POST /api/components/bridge/subscribe`: validated page/table/row binding
 * returning the bound file's revision and a deterministic subscription
 * identity; change detection is by re-subscribing and comparing revisions,
 * no push transport is added); author JSX stays closed; a frame
 * can ask, the host decides, and nothing here touches the parent DOM,
 * storage, or network.
 */
export const COMPONENT_BRIDGE_TYPE = 'mindspace-component-bridge';
export const COMPONENT_BRIDGE_VERSION = 1;

export type ComponentBridgeKind = 'read' | 'query' | 'subscribe' | 'action';

export interface ComponentBridgeCapability {
  /** Approved page or table path inside the vault, or a stable public id. */
  pageId?: string;
  tableId?: string;
  rowId?: string;
}

export interface ComponentBridgeRequest {
  type: typeof COMPONENT_BRIDGE_TYPE;
  version: typeof COMPONENT_BRIDGE_VERSION;
  sessionId: string;
  id: string;
  kind: ComponentBridgeKind;
  capability: ComponentBridgeCapability;
  /** Only for kind 'action': the stored action id to run server-side. */
  actionId?: string;
  /** Required for kind 'action' so a lost response can be retried safely. */
  idempotencyKey?: string;
  /** Bounded free text for a query; never a credential or URL. */
  query?: string;
  /** Asset references are vault paths, never embedded bytes or remote URLs. */
  assetRefs?: string[];
  payload?: unknown;
}

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const SESSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{7,99}$/;
const KINDS: readonly string[] = ['read', 'query', 'subscribe', 'action'];
const FORBIDDEN_KEYS = new Set([
  'token', 'password', 'passwd', 'secret', 'credential', 'credentials', 'apikey',
  'api_key', 'authorization', 'cookie', 'storage', 'localstorage', 'sessionstorage',
  'fetch', 'xmlhttprequest', 'websocket', 'eval', 'function', 'dom', 'window',
  'document', 'parent', 'origin', 'href', 'srcdoc', 'innerhtml',
]);
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const REQUEST_KEYS = new Set([
  'type', 'version', 'sessionId', 'id', 'kind', 'capability',
  'actionId', 'idempotencyKey', 'query', 'assetRefs', 'payload',
]);
const CAPABILITY_KEYS = new Set(['pageId', 'tableId', 'rowId']);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function isSafeId(v: unknown, pattern: RegExp): v is string {
  return (
    typeof v === 'string' &&
    pattern.test(v) &&
    !PROTOTYPE_KEYS.has(v)
  );
}

function capabilityRef(v: unknown, label: string): string {
  if (typeof v !== 'string' || !v || v.length > 200) {
    throw Error(`Invalid component bridge capability ${label}.`);
  }
  if (isSafeId(v, ID_PATTERN) || safeVaultPath(v)) return v;
  throw Error(`Invalid component bridge capability ${label}.`);
}

function validatePayload(value: unknown, depth: number): void {
  if (depth > 5) throw Error('Invalid component bridge payload.');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw Error('Invalid component bridge payload.');
    return;
  }
  if (typeof value === 'string') {
    if (value.length > 10000) throw Error('Invalid component bridge payload.');
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) throw Error('Invalid component bridge payload.');
    for (const item of value) validatePayload(item, depth + 1);
    return;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length > 50) throw Error('Invalid component bridge payload.');
    for (const key of keys) {
      if (
        !key ||
        key.length > 100 ||
        PROTOTYPE_KEYS.has(key) ||
        FORBIDDEN_KEYS.has(key.toLowerCase())
      ) {
        throw Error('Invalid component bridge payload.');
      }
      validatePayload(value[key], depth + 1);
    }
    return;
  }
  throw Error('Invalid component bridge payload.');
}

/**
 * Validate an untrusted bridge message payload and return a normalized
 * request built only from known fields. Throws on anything malformed;
 * nothing is executed here; server read/action/query/subscribe execution is separate.
 */
export function validateComponentBridgeRequest(value: unknown): ComponentBridgeRequest {
  if (!isRecord(value)) throw Error('Invalid component bridge request.');
  for (const key of Object.keys(value)) {
    if (!REQUEST_KEYS.has(key) || PROTOTYPE_KEYS.has(key)) {
      throw Error('Invalid component bridge request.');
    }
  }
  if (
    value['type'] !== COMPONENT_BRIDGE_TYPE ||
    value['version'] !== COMPONENT_BRIDGE_VERSION ||
    !isSafeId(value['sessionId'], SESSION_PATTERN) ||
    !isSafeId(value['id'], ID_PATTERN) ||
    typeof value['kind'] !== 'string' ||
    !KINDS.includes(value['kind'])
  ) {
    throw Error('Invalid component bridge request.');
  }

  const capabilityValue = value['capability'];
  if (!isRecord(capabilityValue)) {
    throw Error('Invalid component bridge capability.');
  }
  for (const key of Object.keys(capabilityValue)) {
    if (!CAPABILITY_KEYS.has(key)) {
      throw Error('Invalid component bridge capability.');
    }
  }
  const capability: ComponentBridgeCapability = {};
  if (capabilityValue['pageId'] !== undefined) {
    capability.pageId = capabilityRef(capabilityValue['pageId'], 'pageId');
  }
  if (capabilityValue['tableId'] !== undefined) {
    capability.tableId = capabilityRef(capabilityValue['tableId'], 'tableId');
  }
  if (capabilityValue['rowId'] !== undefined) {
    if (!isSafeId(capabilityValue['rowId'], ID_PATTERN)) {
      throw Error('Invalid component bridge capability rowId.');
    }
    capability.rowId = capabilityValue['rowId'];
  }
  if (capability.pageId === undefined && capability.tableId === undefined) {
    throw Error('Invalid component bridge capability.');
  }

  const kind = value['kind'] as ComponentBridgeKind;
  const request: ComponentBridgeRequest = {
    type: COMPONENT_BRIDGE_TYPE,
    version: COMPONENT_BRIDGE_VERSION,
    sessionId: value['sessionId'],
    id: value['id'],
    kind,
    capability,
  };

  if (kind === 'action') {
    if (!isSafeId(value['actionId'], ID_PATTERN)) {
      throw Error('Invalid component bridge actionId.');
    }
    if (!isSafeId(value['idempotencyKey'], ID_PATTERN)) {
      throw Error('Invalid component bridge idempotencyKey.');
    }
    request.actionId = value['actionId'];
    request.idempotencyKey = value['idempotencyKey'];
  } else if (value['actionId'] !== undefined || value['idempotencyKey'] !== undefined) {
    throw Error('Invalid component bridge request.');
  }

  if (value['query'] !== undefined) {
    const query = value['query'];
    if (
      typeof query !== 'string' ||
      query.length > 500 ||
      query.startsWith('//') ||
      /[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(query)
    ) {
      throw Error('Invalid component bridge query.');
    }
    request.query = query;
  }

  if (value['assetRefs'] !== undefined) {
    const assetRefs = value['assetRefs'];
    if (
      !Array.isArray(assetRefs) ||
      assetRefs.length > 20 ||
      assetRefs.some(
        (ref) =>
          typeof ref !== 'string' ||
          !ref ||
          ref.length > 200 ||
          !safeVaultPath(ref),
      ) ||
      new Set(assetRefs).size !== assetRefs.length
    ) {
      throw Error('Invalid component bridge assetRefs.');
    }
    request.assetRefs = [...assetRefs];
  }

  if (value['payload'] !== undefined) {
    validatePayload(value['payload'], 0);
    request.payload = value['payload'];
  }

  return request;
}

/**
 * Accept a bridge message only from the expected frame, mirroring the
 * containment probe's source check. Malformed messages are ignored.
 * Acceptance is validation only; it does not execute the request.
 */
export function acceptComponentBridgeMessage(
  event: MessageEvent,
  frame: MessageEventSource | null,
): ComponentBridgeRequest | null {
  if (!frame || event.source !== frame) return null;
  try {
    return validateComponentBridgeRequest(event.data);
  } catch {
    return null;
  }
}
