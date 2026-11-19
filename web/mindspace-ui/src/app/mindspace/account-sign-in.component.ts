import { Component, effect, inject, input, output, signal } from '@angular/core';
import { AuthService, type Verification } from './auth.service';

@Component({
  selector: 'app-account-sign-in',
  template: `
    @if (available()) {
      @if (!opened()) {
        <button type="button" class="btn primary" (click)="opened.set(true)">Continue with Tandem account</button>
      } @else {
        <form class="account-sign-in" (submit)="submit($event)">
          @if (verification(); as challenge) {
            <p>{{ challenge.message }}</p>
            <label>Verification code
              <input name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="6" />
            </label>
            <button type="submit" class="btn primary" [disabled]="busy()">Verify email</button>
            <button type="button" class="btn" (click)="resend(challenge)" [disabled]="busy()">Resend code</button>
          } @else {
            <label>{{ registering() ? 'Email' : 'Email or mobile number' }}
              <input name="identifier" [type]="registering() ? 'email' : 'text'" autocomplete="username" required />
            </label>
            <label>Password
              <input name="password" type="password" [attr.autocomplete]="registering() ? 'new-password' : 'current-password'" required />
            </label>
            @if (registering()) {
              <label>Confirm password
                <input name="confirm" type="password" autocomplete="new-password" required />
              </label>
            }
            <button type="submit" class="btn primary" [disabled]="busy()">{{ registering() ? 'Create account' : 'Sign in' }}</button>
            <button type="button" class="btn" (click)="toggleRegistration()" [disabled]="busy()">{{ registering() ? 'Use an existing account' : 'Create a Tandem account' }}</button>
          }
          <button type="button" class="btn" (click)="cancel()" [disabled]="busy()">Cancel</button>
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
        </form>
      }
    }
  `
})
export class AccountSignInComponent {
  readonly endpoint = input('');
  readonly signedIn = output<void>();
  private readonly auth = inject(AuthService);
  protected readonly available = signal(false);
  protected readonly opened = signal(false);
  protected readonly registering = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly verification = signal<Verification | null>(null);

  constructor() {
    effect((onCleanup) => {
      const endpoint = this.endpoint();
      let live = true;
      this.available.set(false);
      this.cancel();
      void this.auth.available(endpoint).then((enabled) => {
        if (live) this.available.set(enabled);
      });
      onCleanup(() => { live = false; });
    });
  }

  protected toggleRegistration(): void {
    this.registering.update((value) => !value);
    this.error.set('');
  }

  protected cancel(): void {
    this.opened.set(false);
    this.verification.set(null);
    this.error.set('');
    this.registering.set(false);
  }

  protected async submit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement) || this.busy()) return;
    const data = new FormData(event.target);
    const verification = this.verification();
    if (verification) {
      await this.run('verify', { challengeId: verification.challengeId, code: String(data.get('code') ?? '') });
      return;
    }
    const identifier = String(data.get('identifier') ?? '');
    const password = String(data.get('password') ?? '');
    if (this.registering()) {
      await this.run('register', { email: identifier, password, confirmPassword: String(data.get('confirm') ?? '') });
    } else {
      await this.run('login', { identifier, password });
    }
  }

  protected async resend(challenge: Verification): Promise<void> {
    await this.run('resend', { challengeId: challenge.challengeId });
  }

  private async run(action: 'login' | 'register' | 'verify' | 'resend', body: object): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      const verification = await this.auth.authenticate(this.endpoint(), action, body);
      if (verification) this.verification.set(verification);
      else {
        this.cancel();
        this.signedIn.emit();
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Sign-in failed.');
    } finally {
      this.busy.set(false);
    }
  }
}
