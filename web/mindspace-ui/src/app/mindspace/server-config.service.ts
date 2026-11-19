import { Injectable, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { isNativeApp } from './lib/platform';
import { DEFAULT_SERVER_URL, apiBaseFor, normalizeServerUrl, setApiBase } from './lib/server-config';
import { secureGet, secureSet } from './secure-store';

const URL_KEY = 'mindspace-server-url';
const CONFIGURED_KEY = 'mindspace-server-configured';

@Injectable({ providedIn: 'root' })
export class ServerConfigService {
  readonly url = signal(DEFAULT_SERVER_URL);
  readonly configured = signal(false);
  private readonly auth = inject(AuthService);

  constructor() {
    if (isNativeApp()) return;
    const stored = localStorage.getItem(URL_KEY) ?? '';
    const configured = localStorage.getItem(CONFIGURED_KEY) === '1' && !!normalizeServerUrl(stored);
    if (configured) this.url.set(normalizeServerUrl(stored));
    this.configured.set(configured);
    this.applyBase();
  }

  async hydrate(): Promise<void> {
    if (!isNativeApp()) return;
    const stored = (await secureGet(URL_KEY)) ?? '';
    const normalized = normalizeServerUrl(stored);
    const configured = (await secureGet(CONFIGURED_KEY)) === '1' && !!normalized;
    if (configured) this.url.set(normalized);
    this.configured.set(configured);
    this.applyBase();
  }

  async save(url: string, token: string): Promise<string> {
    const normalized = normalizeServerUrl(url);
    if (!normalized) return 'Enter a server address that starts with https:// or http://.';
    if (!token.trim()) return 'Enter the access token.';
    this.url.set(normalized);
    this.configured.set(true);
    await this.auth.set(token);
    this.applyBase();
    await this.persist();
    return '';
  }

  accountEndpoint(url: string): string {
    return apiBaseFor({ native: isNativeApp(), storedUrl: url, pageOrigin: location.origin });
  }

  async useAccountServer(url: string): Promise<void> {
    this.url.set(normalizeServerUrl(url) || location.origin);
    this.configured.set(true);
    this.applyBase();
    await this.persist();
  }

  async clear(): Promise<void> {
    this.configured.set(false);
    await this.auth.signOut();
    this.applyBase();
    await this.persist();
  }

  private applyBase(): void {
    const pageOrigin = typeof location === 'undefined' ? '' : location.origin;
    const stored = this.configured() || isNativeApp() ? this.url() : '';
    setApiBase(apiBaseFor({ native: isNativeApp(), storedUrl: stored, pageOrigin }));
  }

  private async persist(): Promise<void> {
    const url = this.configured() ? this.url() : '';
    const flag = this.configured() ? '1' : '0';
    if (isNativeApp()) {
      await secureSet(URL_KEY, url);
      await secureSet(CONFIGURED_KEY, flag);
      return;
    }
    if (url) localStorage.setItem(URL_KEY, url);
    else localStorage.removeItem(URL_KEY);
    localStorage.setItem(CONFIGURED_KEY, flag);
  }
}
