// @vitest-environment jsdom
import '@angular/compiler';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { setApiBase } from './lib/server-config';

const secureValues = vi.hoisted(() => new Map<string, string>());
vi.mock('./secure-store', () => ({
  secureGet: async (key: string) => secureValues.get(key) ?? null,
  secureSet: async (key: string, value: string) => { secureValues.set(key, value); },
  secureRemove: async (key: string) => { secureValues.delete(key); }
}));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  secureValues.clear();
  delete (window as Window & { Capacitor?: unknown }).Capacitor;
  setApiBase('');
});
it('changes session context when switching between signed-in accounts', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({tokens:{accessToken:'account-token',expiresIn:3600}})));
  const auth = new AuthService();
  await auth.authenticate('', 'login', {});
  const first = auth.contextId();
  expect(auth.account()).toBe(true);
  await auth.authenticate('', 'login', {});
  expect(auth.account()).toBe(true);
  expect(auth.contextId()).toBeGreaterThan(first);
  const second = auth.contextId();
  await auth.set('legacy-token');
  expect(auth.contextId()).toBeGreaterThan(second);
});
it('keeps session context across token renewal for the same account', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({tokens:{accessToken:'account-token',expiresIn:0}})));
  const auth = new AuthService();
  await auth.authenticate('', 'login', {});
  const first = auth.contextId();
  await auth.renew('account-token');
  expect(auth.contextId()).toBe(first);
});


it('uses a real readiness result and keeps a configured but unreachable service in waking state', async () => {
  const fetchMock = vi.fn(async () => Response.json({ enabled: true, ready: false }));
  vi.stubGlobal('fetch', fetchMock);
  const auth = new AuthService();
  expect(await auth.available('')).toBe('waking');
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/ready');
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
});

it('keeps showing the waking state for stale or failing readiness endpoints', async () => {
  for (const status of [404, 503]) {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));
    expect(await new AuthService().available('')).toBe('waking');
  }
});

it('rehydrates a web session through the HttpOnly refresh cookie without storing its token in the browser', async () => {
  const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    if (String(_url).endsWith('/login')) {
      return Response.json({ tokens: { accessToken: 'web-access-1', refreshToken: 'web-refresh-secret', expiresIn: 3600 } });
    }
    return Response.json({ tokens: { accessToken: 'web-access-2', expiresIn: 3600 } });
  });
  vi.stubGlobal('fetch', fetchMock);
  const login = new AuthService();
  await login.authenticate('', 'login', {});
  expect(localStorage.getItem('mindspace-account-session')).toBe(window.location.origin);
  expect(Object.values(localStorage).join('|')).not.toContain('web-refresh-secret');

  const restarted = new AuthService();
  await restarted.hydrate();
  expect(restarted.account()).toBe(true);
  expect(restarted.token()).toBe('web-access-2');
  const refresh = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/refresh'));
  expect(refresh?.[1]).toMatchObject({
    method: 'POST', credentials: 'same-origin', body: '{}'
  });
  expect(Object.values(localStorage).join('|')).not.toContain('web-refresh-secret');
});

it('persists and rotates a native refresh token in secure storage across app rehydration', async () => {
  (window as Window & { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
  const server = 'https://mindspace.example.test';
  setApiBase(server);
  const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    if (String(_url).endsWith('/login')) {
      return Response.json({ tokens: { accessToken: 'native-access-1', refreshToken: 'native-refresh-1', expiresIn: 3600 } });
    }
    return Response.json({ tokens: { accessToken: 'native-access-2', refreshToken: 'native-refresh-2', expiresIn: 3600 } });
  });
  vi.stubGlobal('fetch', fetchMock);
  const login = new AuthService();
  await login.authenticate(server, 'login', {});
  expect(secureValues.get('mindspace-account-refresh')).toContain('native-refresh-1');
  expect(localStorage.getItem('mindspace-token')).toBeNull();

  const restarted = new AuthService();
  await restarted.hydrate();
  expect(restarted.account()).toBe(true);
  expect(restarted.token()).toBe('native-access-2');
  expect(secureValues.get('mindspace-account-refresh')).toContain('native-refresh-2');
  const refresh = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/refresh'));
  expect(refresh?.[1]).toMatchObject({
    method: 'POST', headers: expect.objectContaining({ 'X-Mindspace-Auth': 'native' }),
    body: JSON.stringify({ refreshToken: 'native-refresh-1' })
  });
});
