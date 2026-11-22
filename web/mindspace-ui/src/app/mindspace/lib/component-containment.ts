import { sandboxedHtml } from './html-document';

export const CONTAINMENT_TYPE = 'mindspace-containment';

/** A fixed probe. It is not author JSX. The sandbox attribute stays opaque: scripts run, the parent origin does not. */
export function containmentFrameHtml(): string {
  return sandboxedHtml(`<body><p>Containment probe</p><script>
    var token = 'hidden';
    try { token = localStorage.getItem('mindspace-token') || 'hidden'; } catch (e) { token = 'hidden'; }
    parent.postMessage({ type: '${CONTAINMENT_TYPE}', token: token }, '*');
  </script>`);
}

export function acceptContainmentMessage(event: MessageEvent, frame: MessageEventSource | null): { token: string } | null {
  if (!frame || event.source !== frame) return null;
  const data = event.data as { type?: string; token?: string } | null;
  if (!data || data.type !== CONTAINMENT_TYPE || typeof data.token !== 'string') return null;
  return { token: data.token };
}
