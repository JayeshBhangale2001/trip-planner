import { Injectable, signal } from '@angular/core';
import { isNativeApp } from './lib/platform';
import { migrateBrowserStorage, storageKeys } from './lib/storage';
import { secureGet, secureSet } from './secure-store';

migrateBrowserStorage(localStorage);

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly token = signal(localStorage.getItem(storageKeys.TOKEN) ?? '');

  set(token: string): void {
    const value = token.trim();
    this.token.set(value);
    if (isNativeApp()) {
      void secureSet(storageKeys.TOKEN, value);
      localStorage.removeItem(storageKeys.TOKEN);
      return;
    }
    if (value) localStorage.setItem(storageKeys.TOKEN, value);
    else localStorage.removeItem(storageKeys.TOKEN);
  }

  async hydrate(): Promise<void> {
    if (!isNativeApp()) return;
    const token = await secureGet(storageKeys.TOKEN);
    if (token) this.token.set(token);
    localStorage.removeItem(storageKeys.TOKEN);
  }
}
