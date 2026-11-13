import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../core/api.service';
import { AccessToken, CreatedToken } from '../core/models';

@Component({
  selector: 'app-tokens',
  imports: [FormsModule],
  template: `
    <main class="page">
      <p class="kicker">MCP access</p>
      <h1>Personal access tokens</h1>
      <p class="lede">Mint a token for Grok, Cursor, or ChatGPT. Name it after the client. The secret is shown once. Send it as <code>Authorization: Bearer</code> to <code>/mcp</code>.</p>
      @if (error()) { <p class="toast">{{ error() }}</p> }
      @if (fresh()) {
        <section class="section">
          <h2>Copy this token now</h2>
          <p class="token-once">{{ fresh()!.token }}</p>
          <p class="empty">It will not be shown again. Store it in the connector's header.</p>
        </section>
      }
      <section class="section">
        <label>Name<input name="name" [(ngModel)]="name" placeholder="Grok Bot" /></label>
        <p><button class="btn primary" type="button" (click)="mint()">Mint token</button></p>
      </section>
      <section class="section">
        <h2>Issued</h2>
        @for (token of tokens(); track token.id) {
          <div class="day">
            <div>
              <strong>{{ token.name }}</strong>
              <div class="meta">
                <span class="pill">{{ token.tokenPrefix }}…</span>
                <span class="pill">{{ token.scopes }}</span>
                @if (token.revokedAt) { <span class="pill warn">Revoked</span> }
              </div>
            </div>
            @if (!token.revokedAt) {
              <button class="btn danger" type="button" (click)="revoke(token)">Revoke</button>
            }
          </div>
        } @empty { <p class="empty">No tokens yet.</p> }
      </section>
    </main>
  `
})
export class TokensComponent {
  private readonly api = inject(ApiService);
  protected readonly tokens = signal<AccessToken[]>([]);
  protected readonly fresh = signal<CreatedToken | null>(null);
  protected readonly error = signal('');
  protected name = 'Grok Bot';

  constructor() { void this.load(); }

  protected async mint(): Promise<void> {
    this.error.set('');
    try {
      const created = await this.api.mint(this.name);
      this.fresh.set(created);
      await this.load();
    } catch (err) {
      this.error.set(this.api.message(err));
    }
  }

  protected async revoke(token: AccessToken): Promise<void> {
    await this.api.revoke(token.id);
    await this.load();
  }

  private async load(): Promise<void> {
    try {
      this.tokens.set(await this.api.tokens());
    } catch (err) {
      this.error.set(this.api.message(err));
    }
  }
}
