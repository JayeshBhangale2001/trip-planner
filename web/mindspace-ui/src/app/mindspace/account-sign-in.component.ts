import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { AuthService, type Verification } from './auth.service';
import { IconComponent } from './icon.component';
import { normalizeServerUrl } from './lib/server-config';
import { ServerConfigService } from './server-config.service';

type View = 'methods' | 'email' | 'signup' | 'verify' | 'forgot' | 'token' | 'server';
type Action = 'login' | 'register' | 'verify' | 'resend' | 'token';

const headings: Record<View, string> = {
  methods: 'Sign in',
  email: 'Sign in with email',
  signup: 'Create a Mindspace account',
  verify: 'Verify your email',
  forgot: 'Reset your password',
  token: 'Use a server token',
  server: 'Choose a server'
};

@Component({
  selector: 'app-account-sign-in',
  imports: [IconComponent],
  styleUrl: './account-sign-in.component.scss',
  template: `
    @if (availability() === 'checking' || availability() === 'waking') {
      <section class="sign-in-card" role="status" aria-live="polite" aria-busy="true">
        <p class="sign-in-brand">Mindspace</p>
        <p class="sign-in-status"><span class="sign-in-spinner" aria-hidden="true"></span>
          {{ availability() === 'checking' ? 'Checking the sign-in service…' : 'Waking the sign-in service…' }}
        </p>
      </section>
    } @else {
    <section class="sign-in-card" aria-labelledby="sign-in-title">
      @if (view() !== 'methods') {
        <button type="button" class="sign-in-back" [disabled]="pending() !== null" (click)="show('methods')">
          <app-icon name="chevron-right" /> Back
        </button>
      }
      <p class="sign-in-brand">Mindspace</p>
      <h1 id="sign-in-title" data-testid="setup-title">{{ heading() }}</h1>

      @if (view() === 'methods') {
        <div class="sign-in-methods">
          @if (availability() === 'enabled') {
            <button type="button" class="sign-in-method" (click)="show('email')">
              <app-icon name="mail" /> <span>Sign in with email</span><app-icon name="chevron-right" />
            </button>
          }
          @if (availability() === 'disabled') { <p class="sign-in-hint" role="status">Shared account sign-in is not configured on this server.</p> }
          @if (!accountsOnly()) {
          <button type="button" class="sign-in-method" (click)="show('token')">
            <app-icon name="lock" /> <span>Use a server token</span><app-icon name="chevron-right" />
          </button>
          }
        </div>
        @if (serverUrl() !== null) {
          <button type="button" class="sign-in-link" (click)="show('server')">Change server address</button>
        }
        <ng-content />
      } @else if (view() === 'server') {
        <form class="sign-in-form" (submit)="changeServer($event)">
          <label>Server URL
            <input name="url" type="url" inputmode="url" autocomplete="url" [value]="server()" required />
          </label>
          <button type="submit" class="sign-in-primary">Use this server</button>
        </form>
      } @else if (view() === 'token') {
        <form class="sign-in-form" (submit)="submitToken($event)" [attr.aria-busy]="pending() !== null">
          @if (serverUrl() !== null) {
            <label>Server URL
              <input name="url" data-testid="server-url" type="url" inputmode="url" autocomplete="url"
                [value]="server()" [readOnly]="pending() !== null" required />
            </label>
          }
          <label>Server token
            <input name="token" data-testid="access-token" type="password" autocomplete="current-password" placeholder="Server token"
              [value]="auth.account() ? '' : auth.token()" [readOnly]="pending() !== null" required />
          </label>
          <p class="sign-in-hint" data-testid="token-help">Ask your server administrator for a token if you do not have one. Keep it secret: anyone with this token can open this vault.</p>
          @if (availability() === 'enabled') {
            <button type="button" class="sign-in-link" (click)="show('email')">Sign in with email instead</button>
          }
          <button type="submit" class="sign-in-primary" data-testid="save-setup" [disabled]="pending() !== null">
            @if (pending() === 'token') { <span class="sign-in-spinner" aria-hidden="true"></span> Opening vault… }
            @else { Open server vault }
          </button>
        </form>
      } @else if (view() === 'forgot') {
        <div class="sign-in-form">
          <p class="sign-in-hint" data-testid="forgot-password-help">Password reset by email is not available on this server yet. If you remember your password, go back and sign in. Otherwise ask your server administrator to reset your account, or use a server token if you have one.</p>
          <button type="button" class="sign-in-link" (click)="show('email')">Back to sign in with email</button>
        </div>
      } @else {
        <form class="sign-in-form" (submit)="submitAccount($event)" [attr.aria-busy]="pending() !== null">
          @if (verification(); as challenge) {
            <p class="sign-in-hint">{{ challenge.message }}</p>
            <label>Verification code
              <input name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="6" pattern="[0-9]{6}"
                [readOnly]="pending() !== null" />
            </label>
            <button type="submit" class="sign-in-primary" [disabled]="pending() !== null">
              @if (pending() === 'verify') { <span class="sign-in-spinner" aria-hidden="true"></span> Verifying… }
              @else { Verify email }
            </button>
            <button type="button" class="sign-in-link" (click)="resend(challenge)" [disabled]="pending() !== null">
              @if (pending() === 'resend') { <span class="sign-in-spinner" aria-hidden="true"></span> Sending code… }
              @else { Resend code }
            </button>
          } @else {
            <label>{{ view() === 'signup' ? 'Email' : 'Email or mobile number' }}
              <input name="identifier" [type]="view() === 'signup' ? 'email' : 'text'" autocomplete="username" required
                [readOnly]="pending() !== null" />
            </label>
            <label>Password
              <input name="password" type="password" [attr.autocomplete]="view() === 'signup' ? 'new-password' : 'current-password'"
                [readOnly]="pending() !== null" required />
            </label>
            @if (view() === 'signup') {
              <label>Confirm password
                <input name="confirm" type="password" autocomplete="new-password" [readOnly]="pending() !== null" required />
              </label>
              <p class="sign-in-hint" data-testid="password-rules">Use a long, unique password you do not use on other sites. Your server may reject weak passwords.</p>
            }
            <button type="submit" class="sign-in-primary" [disabled]="pending() !== null">
              @if (pending()) { <span class="sign-in-spinner" aria-hidden="true"></span> }
              {{ pending() === 'login' ? 'Signing in…' : pending() === 'register' ? 'Creating account…' : view() === 'signup' ? 'Create account' : 'Sign in' }}
            </button>
            @if (view() === 'email') {
              <button type="button" class="sign-in-link" data-testid="forgot-password" (click)="show('forgot')" [disabled]="pending() !== null">Forgot password?</button>
            }
            <button type="button" class="sign-in-link" (click)="show(view() === 'signup' ? 'email' : 'signup')" [disabled]="pending() !== null">
              {{ view() === 'signup' ? 'Use an existing account' : 'Create a Mindspace account' }}
            </button>
          }
        </form>
      }

      @if (pending() === 'login') {
        <p class="sign-in-hint" role="status">The first sign-in after inactivity may take a minute. Keep this window open.</p>
      }
      @if (error()) { <p class="sign-in-error" role="alert">{{ error() }}</p> }
    </section>
    }
  `
})
export class AccountSignInComponent {
  readonly accountsOnly = input(false);
  readonly endpoint = input('');
  readonly serverUrl = input<string | null>(null);
  readonly connectAccount = input.required<(server: string) => Promise<void>>();
  readonly connectToken = input.required<(token: string, server: string) => Promise<void>>();

  protected readonly auth = inject(AuthService);
  protected readonly availability = signal<'checking' | 'enabled' | 'disabled' | 'waking'>('checking');
  protected readonly view = signal<View>('methods');
  protected readonly heading = computed(() => headings[this.view()]);
  protected readonly pending = signal<Action | null>(null);
  protected readonly error = signal('');
  protected readonly verification = signal<Verification | null>(null);
  protected readonly server = computed(() => this.chosenServer() || this.serverUrl() || '');
  private readonly chosenServer = signal('');
  private readonly config = inject(ServerConfigService);
  private readonly authEndpoint = computed(() => this.serverUrl() === null ? this.endpoint() : this.config.accountEndpoint(this.server()));

  constructor() {
    effect(onCleanup => {
      const endpoint = this.authEndpoint();
      let active = true;
      let retry: ReturnType<typeof setTimeout> | undefined;
      this.availability.set('checking');
      const check = async () => {
        const state = await this.auth.available(endpoint);
        if (!active) return;
        this.availability.set(state);
        if (state === 'waking') retry = setTimeout(() => void check(), 5_000);
      };
      void check();
      onCleanup(() => {
        active = false;
        if (retry !== undefined) clearTimeout(retry);
      });
    });
  }

  protected show(view: View): void {
    if (this.pending()) return;
    this.error.set('');
    this.verification.set(null);
    this.view.set(view);
  }

  protected changeServer(event: SubmitEvent): void {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement)) return;
    const server = normalizeServerUrl(String(new FormData(event.target).get('url') ?? ''));
    if (!server) {
      this.error.set('Enter a server address that starts with https:// or http://.');
      return;
    }
    this.chosenServer.set(server);
    this.show('methods');
  }

  protected async submitToken(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement)) return;
    const data = new FormData(event.target);
    const token = String(data.get('token') ?? '').trim();
    const server = String(data.get('url') ?? this.server());
    await this.run('token', () => this.connectToken()(token, server));
  }

  protected async submitAccount(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement)) return;
    const data = new FormData(event.target);
    const verification = this.verification();
    if (verification) {
      await this.authenticate('verify', { challengeId: verification.challengeId, code: String(data.get('code') ?? '') });
      return;
    }
    const identifier = String(data.get('identifier') ?? '').trim();
    const password = String(data.get('password') ?? '');
    if (this.view() === 'signup') {
      const confirmPassword = String(data.get('confirm') ?? '');
      if (password !== confirmPassword) {
        this.error.set('Passwords do not match.');
        return;
      }
      await this.authenticate('register', { email: identifier, password, confirmPassword });
    } else {
      await this.authenticate('login', { identifier, password });
    }
  }

  protected async resend(challenge: Verification): Promise<void> {
    await this.authenticate('resend', { challengeId: challenge.challengeId });
  }

  private authenticate(action: Exclude<Action, 'token'>, body: object): Promise<void> {
    return this.run(action, async () => {
      const verification = await this.auth.authenticate(this.authEndpoint(), action, body);
      if (verification) {
        this.verification.set(verification);
        this.view.set('verify');
      } else {
        await this.connectAccount()(this.server());
      }
    });
  }

  private async run(action: Action, operation: () => Promise<void>): Promise<void> {
    if (this.pending()) return;
    this.pending.set(action);
    this.error.set('');
    try {
      await operation();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Sign-in failed. Try again.');
    } finally {
      this.pending.set(null);
    }
  }
}
