import { Injectable, signal } from '@angular/core';
import { isNativeApp } from './lib/platform';
import { currentApiBase } from './lib/server-config';
import { migrateBrowserStorage, storageKeys } from './lib/storage';
import { secureGet, secureSet } from './secure-store';

migrateBrowserStorage(localStorage);

const ACCOUNT_SESSION = 'mindspace-account-session';
const NATIVE_REFRESH = 'mindspace-account-refresh';

interface AccountTokens {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}

export interface Verification {
  challengeId: string;
  maskedDestination: string;
  resendCooldownSeconds: number;
  message: string;
}

interface AuthReply {
  tokens?: AccountTokens;
  verification?: Verification;
  title?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly token = signal(localStorage.getItem(storageKeys.TOKEN) ?? '');
  readonly account = signal(false);
  private refreshToken = '';
  private expiresAt = 0;
  private accountServer = '';
  private refreshRequest: Promise<boolean> | null = null;
  private generation = 0;
  private readonly sessionGeneration = signal(0);
  readonly contextId = this.sessionGeneration.asReadonly();
  private advanceContext(): void { this.generation++; this.sessionGeneration.update(n => n + 1); }

  async set(token: string): Promise<void> {
    const value = token.trim();
    this.clearAccount();
    this.token.set(value);
    if (isNativeApp()) {
      localStorage.removeItem(storageKeys.TOKEN);
      await Promise.all([secureSet(storageKeys.TOKEN, value), secureSet(NATIVE_REFRESH, '')]);
      return;
    }
    if (value) localStorage.setItem(storageKeys.TOKEN, value);
    else localStorage.removeItem(storageKeys.TOKEN);
  }

  async hydrate(): Promise<void> {
    const server = currentApiBase();
    if (isNativeApp()) {
      const stored = await secureGet(NATIVE_REFRESH);
      if (stored) {
        try {
          const session = JSON.parse(stored) as { server: string; token: string };
          if (session.server === server && session.token) this.refreshToken = session.token;
        } catch { /* Ignore unreadable or old session data. */ }
      }
      if (!this.refreshToken) {
        const token = await secureGet(storageKeys.TOKEN);
        if (token) this.token.set(token);
        localStorage.removeItem(storageKeys.TOKEN);
        return;
      }
    } else if (localStorage.getItem(ACCOUNT_SESSION) !== this.origin(server)) {
      return;
    }
    this.accountServer = server;
    this.account.set(true);
    try { await this.refresh(); } catch { /* The user can retry sign-in when the service recovers. */ }
  }

  async available(server = currentApiBase()): Promise<'enabled' | 'disabled' | 'waking'> {
    if (!this.canUse(server)) return 'disabled';
    try {
      const response = await fetch(this.endpoint(server, 'ready'), { cache: 'no-store' });
      if (!response.ok) return 'waking';
      const status = await response.json() as { enabled?: boolean; ready?: boolean };
      if (status.enabled === false) return 'disabled';
      return status.enabled === true && status.ready === true ? 'enabled' : 'waking';
    } catch {
      // A service that is waking or temporarily unreachable is not the same as a disabled sign-in setup.
      return 'waking';
    }
  }

  canUse(server: string): boolean {
    const origin = new URL(server || location.origin, location.origin);
    return isNativeApp() ? origin.protocol === 'https:' :
      origin.origin === location.origin && (origin.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(origin.hostname));
  }

  async authenticate(server: string, action: 'login' | 'register' | 'verify' | 'resend', body: object): Promise<Verification | null> {
    if (!this.canUse(server)) throw new Error('Open the Mindspace server in this browser to sign in.');
    const result = await this.send(server, action, body);
    if (result.verification) return result.verification;
    if (!result.tokens) throw new Error('Sign-in did not return a session.');
    this.advanceContext();
    this.accountServer = server;
    await this.useAccount(result.tokens);
    return null;
  }

  async getToken(): Promise<string> {
    if (this.account() && this.accountServer === currentApiBase() && Date.now() >= this.expiresAt - 15_000) await this.refresh();
    if (this.account() && this.accountServer !== currentApiBase()) return '';
    return this.token();
  }

  async renew(rejected: string): Promise<boolean> {
    if (!this.account() || this.accountServer !== currentApiBase()) return false;
    if (rejected !== this.token() && this.token()) return true;
    return this.refresh();
  }

  async signOut(): Promise<void> {
    const server = this.accountServer;
    const refreshToken = this.refreshToken;
    const account = this.account();
    if (this.refreshRequest) {
      try { await this.refreshRequest; } catch { /* Local sign-out is still possible. */ }
    }
    const latest = this.refreshToken || refreshToken;
    await this.set('');
    if (account) {
      try { await this.send(server, 'logout', isNativeApp() ? { refreshToken: latest } : {}); }
      catch { /* Expired or offline sessions have already been cleared here. */ }
    }
  }

  private refresh(): Promise<boolean> {
    if (this.refreshRequest) return this.refreshRequest;
    const generation = this.generation;
    const server = this.accountServer;
    const work = async () => {
      if (!this.account() || generation !== this.generation) return false;
      try {
        const result = await this.send(server, 'refresh', isNativeApp() ? { refreshToken: this.refreshToken } : {});
        if (!result.tokens || generation !== this.generation) return false;
        await this.useAccount(result.tokens);
        return true;
      } catch (error) {
        if (error instanceof AuthFailure && [401, 403, 404].includes(error.status) && generation === this.generation) {
          await this.set('');
          return false;
        }
        throw error;
      }
    };
    const operation = !isNativeApp() && navigator.locks
      ? navigator.locks.request('mindspace-account-refresh', work)
      : work();
    const pending: Promise<boolean> = operation.finally(() => {
      if (this.refreshRequest === pending) this.refreshRequest = null;
    });
    this.refreshRequest = pending;
    return pending;
  }

  private async useAccount(tokens: AccountTokens): Promise<void> {
    this.expiresAt = Date.now() + tokens.expiresIn * 1000;
    this.refreshToken = tokens.refreshToken ?? '';
    this.token.set(tokens.accessToken);
    this.account.set(true);
    localStorage.removeItem(storageKeys.TOKEN);
    if (isNativeApp()) {
      await secureSet(storageKeys.TOKEN, '');
      await secureSet(NATIVE_REFRESH, JSON.stringify({ server: this.accountServer, token: this.refreshToken }));
    } else {
      localStorage.setItem(ACCOUNT_SESSION, this.origin(this.accountServer));
    }
  }

  private clearAccount(): void {
    this.advanceContext();
    this.account.set(false);
    this.accountServer = '';
    this.refreshToken = '';
    this.expiresAt = 0;
    localStorage.removeItem(ACCOUNT_SESSION);
  }

  private origin(server: string): string { return server || location.origin; }

  private endpoint(server: string, action: string): string { return `${server}/api/auth/${action}`; }

  private async send(server: string, action: string, body: object): Promise<AuthReply> {
    const response = await fetch(this.endpoint(server, action), {
      method: 'POST',
      credentials: isNativeApp() ? 'omit' : 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Mindspace-Auth': isNativeApp() ? 'native' : 'web' },
      body: JSON.stringify(body)
    });
    if (response.status === 204) return {};
    const result = await response.json().catch(() => ({})) as AuthReply;
    if (!response.ok) throw new AuthFailure(response.status, result.title || 'Sign-in could not be completed.');
    return result;
  }
}

class AuthFailure extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
