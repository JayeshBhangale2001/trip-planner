import { describe, expect, it } from 'vitest';
import { acceptContainmentMessage, CONTAINMENT_TYPE, containmentFrameHtml } from './component-containment';

describe('component containment', () => {
  it('builds an opaque frame and ignores a message from anywhere else', () => {
    const html = containmentFrameHtml();
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain(CONTAINMENT_TYPE);
    const frame = {} as MessageEventSource;
    const other = {} as MessageEventSource;
    expect(acceptContainmentMessage({ source: other, data: { type: CONTAINMENT_TYPE, token: 'secret' } } as MessageEvent, frame)).toBeNull();
    expect(acceptContainmentMessage({ source: frame, data: { type: 'other', token: 'secret' } } as MessageEvent, frame)).toBeNull();
    expect(acceptContainmentMessage({ source: frame, data: { type: CONTAINMENT_TYPE, token: 'hidden' } } as MessageEvent, frame)).toEqual({ token: 'hidden' });
  });
});
