import { Injectable, signal } from '@angular/core';
import { migrateBrowserStorage, storageKeys } from './lib/storage';

migrateBrowserStorage(localStorage);

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly token = signal(localStorage.getItem(storageKeys.TOKEN) ?? '');

  set(token: string): void {
    const value = token.trim();
    this.token.set(value);
    if (value) localStorage.setItem(storageKeys.TOKEN, value);
    else localStorage.removeItem(storageKeys.TOKEN);
  }
}
