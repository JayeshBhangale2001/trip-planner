import { Injectable, signal } from '@angular/core';

const KEY = 'tp.token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly token = signal<string | null>(localStorage.getItem(KEY));

  set(token: string): void {
    localStorage.setItem(KEY, token.trim());
    this.token.set(token.trim());
  }

  clear(): void {
    localStorage.removeItem(KEY);
    this.token.set(null);
  }
}
