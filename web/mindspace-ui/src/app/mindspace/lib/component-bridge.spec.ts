import { describe, expect, it } from 'vitest';
import {
  acceptComponentBridgeMessage,
  COMPONENT_BRIDGE_TYPE,
  COMPONENT_BRIDGE_VERSION,
  validateComponentBridgeRequest,
} from './component-bridge';

const request = (overrides: Record<string, unknown> = {}) => ({
  type: COMPONENT_BRIDGE_TYPE,
  version: COMPONENT_BRIDGE_VERSION,
  sessionId: 'session-1234',
  id: 'req-1',
  kind: 'read',
  capability: { pageId: 'Places/Khajjiar.md', tableId: 'trips-table', rowId: 'row-1' },
  assetRefs: ['Attachments/map.jpg'],
  payload: { filter: 'open', limit: 5 },
  ...overrides,
});

describe('validateComponentBridgeRequest', () => {
  it('accepts a read bound to a vault page, table and row', () => {
    expect(validateComponentBridgeRequest(request())).toEqual({
      type: COMPONENT_BRIDGE_TYPE,
      version: COMPONENT_BRIDGE_VERSION,
      sessionId: 'session-1234',
      id: 'req-1',
      kind: 'read',
      capability: { pageId: 'Places/Khajjiar.md', tableId: 'trips-table', rowId: 'row-1' },
      assetRefs: ['Attachments/map.jpg'],
      payload: { filter: 'open', limit: 5 },
    });
  });

  it('accepts a bounded query and a stable public page id', () => {
    const validated = validateComponentBridgeRequest(
      request({
        kind: 'query',
        query: 'open trips near Khajjiar',
        capability: { pageId: 'welcome-page' },
        assetRefs: undefined,
        payload: undefined,
      }),
    );
    expect(validated.kind).toBe('query');
    expect(validated.query).toBe('open trips near Khajjiar');
    expect(validated.capability).toEqual({ pageId: 'welcome-page' });
  });

  it('requires actionId and idempotencyKey for actions, and only for actions', () => {
    const action = validateComponentBridgeRequest(
      request({ kind: 'action', actionId: 'close-row', idempotencyKey: 'req-1-retry' }),
    );
    expect(action.actionId).toBe('close-row');
    expect(action.idempotencyKey).toBe('req-1-retry');
    expect(() =>
      validateComponentBridgeRequest(request({ kind: 'action', actionId: 'close-row' })),
    ).toThrow(/idempotencyKey/);
    expect(() =>
      validateComponentBridgeRequest(
        request({ kind: 'read', actionId: 'close-row', idempotencyKey: 'req-1-retry' }),
      ),
    ).toThrow(/component bridge request/);
  });

  it('rejects bad envelope, session, kind and unknown keys', () => {
    expect(() => validateComponentBridgeRequest(null)).toThrow(/component bridge request/);
    expect(() => validateComponentBridgeRequest(request({ type: 'other' }))).toThrow(
      /component bridge request/,
    );
    expect(() => validateComponentBridgeRequest(request({ version: 2 }))).toThrow(
      /component bridge request/,
    );
    expect(() => validateComponentBridgeRequest(request({ sessionId: 'short' }))).toThrow(
      /component bridge request/,
    );
    expect(() => validateComponentBridgeRequest(request({ id: '../req' }))).toThrow(
      /component bridge request/,
    );
    expect(() => validateComponentBridgeRequest(request({ kind: 'execute' }))).toThrow(
      /component bridge request/,
    );
    expect(() => validateComponentBridgeRequest(request({ token: 'secret' }))).toThrow(
      /component bridge request/,
    );
  });

  it('rejects unbound, unknown or unsafe capabilities', () => {
    expect(() =>
      validateComponentBridgeRequest(request({ capability: { rowId: 'row-1' } })),
    ).toThrow(/capability/);
    expect(() =>
      validateComponentBridgeRequest(
        request({ capability: { pageId: 'Welcome.md', vault: 'other' } }),
      ),
    ).toThrow(/capability/);
    expect(() =>
      validateComponentBridgeRequest(
        request({ capability: { pageId: 'https://example.com/page' } }),
      ),
    ).toThrow(/capability/);
    expect(() =>
      validateComponentBridgeRequest(request({ capability: { pageId: '../outside.md' } })),
    ).toThrow(/capability/);
    expect(() =>
      validateComponentBridgeRequest(
        request({ capability: { tableId: 'trips', rowId: 'folder/row-1' } }),
      ),
    ).toThrow(/rowId/);
  });

  it('rejects URL queries and unsafe or duplicate asset references', () => {
    expect(() =>
      validateComponentBridgeRequest(request({ kind: 'query', query: 'https://example.com' })),
    ).toThrow(/query/);
    expect(() =>
      validateComponentBridgeRequest(request({ kind: 'query', query: '//example.com' })),
    ).toThrow(/query/);
    expect(() =>
      validateComponentBridgeRequest(request({ kind: 'query', query: 'x'.repeat(501) })),
    ).toThrow(/query/);
    expect(() =>
      validateComponentBridgeRequest(request({ assetRefs: ['https://example.com/a.jpg'] })),
    ).toThrow(/assetRefs/);
    expect(() =>
      validateComponentBridgeRequest(request({ assetRefs: ['data:image/png;base64,xx'] })),
    ).toThrow(/assetRefs/);
    expect(() =>
      validateComponentBridgeRequest(request({ assetRefs: ['/absolute.jpg'] })),
    ).toThrow(/assetRefs/);
    expect(() =>
      validateComponentBridgeRequest(request({ assetRefs: ['../secret.jpg'] })),
    ).toThrow(/assetRefs/);
    expect(() =>
      validateComponentBridgeRequest(
        request({ assetRefs: ['Attachments/a.jpg', 'Attachments/a.jpg'] }),
      ),
    ).toThrow(/assetRefs/);
  });

  it('rejects forbidden, non-JSON and over-deep payloads', () => {
    expect(() =>
      validateComponentBridgeRequest(request({ payload: { token: 'secret' } })),
    ).toThrow(/payload/);
    expect(() =>
      validateComponentBridgeRequest(request({ payload: { nested: { localStorage: {} } } })),
    ).toThrow(/payload/);
    expect(() =>
      validateComponentBridgeRequest(
        request({ payload: JSON.parse('{"__proto__":{"polluted":true}}') }),
      ),
    ).toThrow(/payload/);
    expect(() => validateComponentBridgeRequest(request({ payload: Number.NaN }))).toThrow(
      /payload/,
    );
    expect(() =>
      validateComponentBridgeRequest(request({ payload: { run: () => 1 } })),
    ).toThrow(/payload/);
    const tooDeep = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };
    expect(() => validateComponentBridgeRequest(request({ payload: tooDeep }))).toThrow(/payload/);
  });
});

describe('acceptComponentBridgeMessage', () => {
  it('accepts validated messages only from the expected frame', () => {
    const frame = {} as MessageEventSource;
    const other = {} as MessageEventSource;
    expect(
      acceptComponentBridgeMessage({ source: other, data: request() } as MessageEvent, frame),
    ).toBeNull();
    expect(
      acceptComponentBridgeMessage(
        { source: frame, data: request({ kind: 'nope' }) } as MessageEvent,
        frame,
      ),
    ).toBeNull();
    expect(
      acceptComponentBridgeMessage({ source: frame, data: request() } as MessageEvent, frame),
    ).toMatchObject({ id: 'req-1', kind: 'read' });
    expect(
      acceptComponentBridgeMessage({ source: frame, data: request() } as MessageEvent, null),
    ).toBeNull();
  });
});
