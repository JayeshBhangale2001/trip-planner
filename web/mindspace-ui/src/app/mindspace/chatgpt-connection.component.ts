import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from './auth.service';
import { ServerConfigService } from './server-config.service';
import { AccountSignInComponent } from './account-sign-in.component';
import { isNativeApp } from './lib/platform';
import { currentApiBase, setApiBase } from './lib/server-config';
interface VaultChoice {
  id: string;
  name: string;
  displayName?: string;
  role: string;
}
interface Connection {
  id: string;
  clientName?: string;
  scope: string;
  refreshExpiresAt: string;
  vaultIdsJson: string;
}
@Component({
  selector: 'app-chatgpt-connection',
  imports: [AccountSignInComponent, RouterLink],
  template: `<main>
    <a routerLink="/">← Mindspace</a>
    <h1>{{ manage ? 'Connected apps' : 'Connect Mindspace to ' + clientName() }}</h1>
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    }
    @if (loading()) {
      <p role="status">Loading…</p>
    } @else if (valid() && !auth.account()) {
      <p>Sign in to your Mindspace account to continue.</p>
      <app-account-sign-in
        [accountsOnly]="true"
        [connectAccount]="signedIn"
        [connectToken]="rejectToken"
      />
    } @else if (valid() && manage) {
      @for (connection of connections(); track connection.id) {
        <section>
          <h2>{{ connection.clientName || 'ChatGPT' }}</h2>
          <p>{{ permissions(connection.scope) }}</p>
          <p>Approved vaults: {{ names(connection.vaultIdsJson) }}</p>
          <p>Expires {{ date(connection.refreshExpiresAt) }}</p>
          <button [disabled]="busy()" (click)="disconnect(connection.id)">
            Disconnect {{ connection.clientName || 'ChatGPT' }}
          </button>
        </section>
      } @empty {
        <p>No connected apps.</p>
      }
    } @else if (valid() && auth.account()) {
      <p>{{ clientName() }} can access only the vaults you select, using your current permissions.</p>
      <p>Signed in as {{ accountName() }}</p>
      <p>Requested permissions: {{ permissions(scope()) }}</p>
      @if (scope().includes('vault:manage')) {
        <p>Management also allows creating vaults and managing sharing where you are an owner.</p>
      }
      @if (scope().includes('vault:write')) { <label><input type="checkbox" [checked]="allowWrite()" (change)="allowWrite.set($any($event.target).checked)" /> Allow changes to vault content</label> }
      @if (scope().includes('vault:manage')) { <label><input type="checkbox" [checked]="allowManage()" (change)="allowManage.set($any($event.target).checked)" /> Allow vault and sharing management</label> }
      <fieldset>
        <legend>Allow these vaults</legend>
        @for (vault of vaults(); track vault.id) {
          <label
            ><input
              type="checkbox"
              [checked]="selected().has(vault.id)"
              (change)="select(vault.id, $event)"
            />
            {{ vault.displayName || vault.name }} ({{ vault.role }})</label
          >
        }
      </fieldset>
      <button [disabled]="busy() || !selected().size" (click)="approve()">
        {{ busy() ? 'Connecting…' : 'Allow ' + clientName() }}
      </button>
      <button [disabled]="busy()" (click)="cancel()">Cancel</button
      ><button [disabled]="busy()" (click)="switchAccount()">Use a different account</button>
    }
  </main>`,
  styles: `
    :host {
      display: block;
      min-height: 100dvh;
      background: var(--bg, #fff);
      color: var(--ink, #222);
      overflow: auto;
    }
    main {
      max-width: 620px;
      margin: 5vh auto;
      padding: 24px;
      font: 16px system-ui;
    }
    h1 {
      font-size: 28px;
    }
    a {
      color: inherit;
    }
    label {
      display: flex;
      gap: 12px;
      padding: 12px 0;
      align-items: center;
    }
    input {
      width: 20px;
      height: 20px;
    }
    fieldset,
    section {
      border: 1px solid var(--line, #ddd);
      border-radius: 10px;
      padding: 16px;
      margin: 20px 0;
    }
    button {
      min-height: 44px;
      padding: 10px 16px;
      margin: 6px 8px 6px 0;
      cursor: pointer;
    }
    p {
      line-height: 1.5;
    }
    p[role='alert'] {
      color: #b42318;
    }
  `,
})
export class ChatgptConnectionComponent {
  protected readonly auth = inject(AuthService);
  private readonly config = inject(ServerConfigService);
  private readonly route = inject(ActivatedRoute);
  protected readonly manage = location.pathname === '/settings/connections';
  protected readonly loading = signal(true);
  protected readonly valid = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly clientName = signal('ChatGPT');
  protected readonly scope = signal('');
  protected readonly vaults = signal<VaultChoice[]>([]);
  protected readonly allowWrite = signal(false);
  protected readonly allowManage = signal(false);
  protected readonly accountName = signal('your account');
  protected readonly connections = signal<Connection[]>([]);
  protected readonly selected = signal(new Set<string>());
  readonly rejectToken = async () => {
    throw Error('An account is required.');
  };
  readonly signedIn = async () => {
    await this.load();
  };
  constructor() {
    void this.initialize();
  }
  private async initialize() {
    try {
      await this.config.hydrate();
      if (!this.manage && !isNativeApp()) setApiBase('');
      if (!this.manage) {
        const q = this.route.snapshot.queryParamMap;
        const result = await fetch(
          '/oauth/request?' +
            q.keys
              .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(q.get(k) ?? '')}`)
              .join('&'),
          { cache: 'no-store' },
        );
        if (!result.ok)
          throw Error(
            'Invalid connection request, or ChatGPT connections are not enabled on this server.',
          );
        const requestInfo = await result.json();
        this.scope.set(requestInfo.scope ?? '');
        if (typeof requestInfo.clientName === 'string' && requestInfo.clientName.trim())
          this.clientName.set(requestInfo.clientName);
      }
      if (!this.manage && !isNativeApp()) await this.config.useAccountServer(location.origin);
      this.valid.set(true);
      await this.auth.hydrate();
      if (this.auth.account()) await this.load();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Could not load connection.');
    } finally {
      this.loading.set(false);
    }
  }
  private async request(path: string, options: RequestInit = {}) {
    const token = await this.auth.getToken();
    const response = await fetch(currentApiBase() + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!response.ok) throw Error('The request failed. Sign in again or retry.');
    return response.status === 204 ? null : response.json();
  }
  private async load() {
    const session = await this.request('/api/session');
    this.accountName.set(session.name || 'your account');
    this.vaults.set(await this.request('/api/vaults'));
    if (this.manage) this.connections.set(await this.request('/api/oauth/connections'));
  }
  protected select(id: string, event: Event) {
    this.selected.update((ids) => {
      const next = new Set(ids);
      (event.target as HTMLInputElement).checked ? next.add(id) : next.delete(id);
      return next;
    });
  }
  protected permissions(scope: string) {
    return scope
      .split(' ')
      .map(
        (s) =>
          ({
            'vault:read': 'Read vault content',
            'vault:write': 'Edit vault content',
            'vault:manage': 'Manage vaults and sharing',
          })[s] ?? s,
      )
      .join(', ');
  }
  protected date(value: string) {
    return new Date(value).toLocaleDateString();
  }
  protected names(json: string) {
    const ids: string[] = JSON.parse(json);
    return (
      this.vaults()
        .filter((v) => ids.includes(v.id))
        .map((v) => v.displayName || v.name)
        .join(', ') || 'No currently accessible vaults'
    );
  }
  protected async approve() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const q = this.route.snapshot.queryParamMap;
    try {
      const request = {
        clientId: q.get('client_id'),
        redirectUri: q.get('redirect_uri'),
        responseType: q.get('response_type'),
        codeChallenge: q.get('code_challenge'),
        codeChallengeMethod: q.get('code_challenge_method'),
        scope: ['vault:read', ...(this.allowWrite() && this.scope().includes('vault:write') ? ['vault:write'] : []), ...(this.allowManage() && this.scope().includes('vault:manage') ? ['vault:manage'] : [])].join(' '),
        state: q.get('state'),
        resource: q.get('resource'),
      };
      const result = await this.request('/api/oauth/authorize', {
        method: 'POST',
        body: JSON.stringify({ request, vaultIds: [...this.selected()] }),
      });
      location.assign(result.redirect);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Connection failed.');
      this.busy.set(false);
    }
  }
  protected cancel() {
    const q = this.route.snapshot.queryParamMap,
      callback = new URL(q.get('redirect_uri')!);
    callback.searchParams.set('error', 'access_denied');
    callback.searchParams.set('state', q.get('state')!);
    callback.searchParams.set('iss', location.origin);
    location.assign(callback.href);
  }
  protected async disconnect(id: string) {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.request('/api/oauth/connections/' + id, { method: 'DELETE' });
      await this.load();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'Disconnect failed.');
    } finally {
      this.busy.set(false);
    }
  }
  protected async switchAccount() {
    try {
      await this.auth.signOut();
      this.selected.set(new Set());
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not switch accounts.');
    }
  }
}
