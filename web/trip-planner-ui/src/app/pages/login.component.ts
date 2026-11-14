import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  template: `
    <main class="page login card">
      <p class="kicker">Mosaic</p>
      <h1>Sign in</h1>
      <p class="lede">The admin token unlocks Trips and access tokens. Notes do not need it. On Render the token is <code>ADMIN_TOKEN</code>. Locally, docker compose sets it to <code>dev-admin-token</code>.</p>
      <label for="token">Admin token</label>
      <input id="token" type="password" name="token" [(ngModel)]="token" autocomplete="current-password" />
      @if (error()) { <p class="pill warn">{{ error() }}</p> }
      <p><button class="btn primary" type="button" (click)="submit()" [disabled]="busy()">Continue</button></p>
    </main>
  `
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  protected token = '';
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected async submit(): Promise<void> {
    this.error.set('');
    this.busy.set(true);
    this.auth.set(this.token);
    try {
      await this.api.me();
      await this.router.navigateByUrl('/trips');
    } catch (err) {
      this.auth.clear();
      this.error.set(this.api.message(err));
    } finally {
      this.busy.set(false);
    }
  }
}
