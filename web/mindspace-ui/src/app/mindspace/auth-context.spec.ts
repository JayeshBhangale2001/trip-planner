// @vitest-environment jsdom
import '@angular/compiler';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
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
