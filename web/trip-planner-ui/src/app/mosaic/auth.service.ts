import { Injectable, signal } from '@angular/core';

const KEY = 'mosaic-token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly token = signal(localStorage.getItem(KEY) ?? '');

  set(token: string): void {
    const value = token.trim();
    this.token.set(value);
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  }
}
