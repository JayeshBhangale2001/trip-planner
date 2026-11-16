export const DEFAULT_SERVER_URL = 'https://mindspace-vault.onrender.com';

let apiBase = '';

/** Keep an http(s) origin, plus a path when the server is not hosted at the root. */
export function normalizeServerUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return '';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
  if (url.username || url.password) return '';
  const path = url.pathname.replace(/\/+$/, '');
  return path ? `${url.origin}${path}` : url.origin;
}

export function apiBaseFor(input: { native: boolean; storedUrl: string; pageOrigin: string }): string {
  const stored = normalizeServerUrl(input.storedUrl);
  if (input.native) return stored || DEFAULT_SERVER_URL;
  if (!stored) return '';
  if (sameServer(stored, input.pageOrigin)) return '';
  return stored;
}

export function setApiBase(url: string): void {
  apiBase = url.replace(/\/+$/, '');
}

/** Apply a server saved by the phone setup before the first API call. The installed app hydrates asynchronously. */
export function applyStoredServerBase(): void {
  if (typeof localStorage === 'undefined' || typeof location === 'undefined') return;
  const native = typeof window !== 'undefined' && !!(window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
  if (native) return;
  const stored = localStorage.getItem('mindspace-server-url') ?? '';
  const configured = localStorage.getItem('mindspace-server-configured') === '1';
  setApiBase(apiBaseFor({ native: false, storedUrl: configured ? stored : '', pageOrigin: location.origin }));
}

export function currentApiBase(): string {
  return apiBase;
}

/** Prefix absolute API calls. Asset paths stay relative when no server base is set. */
export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/api/')) return path;
  if (!apiBase) return path;
  return `${apiBase}${path}`;
}

function sameServer(stored: string, pageOrigin: string): boolean {
  try {
    const server = new URL(stored);
    const page = new URL(pageOrigin);
    return server.origin === page.origin && server.pathname === '/';
  } catch {
    return false;
  }
}
