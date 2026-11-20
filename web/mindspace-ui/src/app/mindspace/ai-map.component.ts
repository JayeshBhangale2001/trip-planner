import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from './auth.service';
import { VaultApi } from './vault-api';
import { VaultService } from './vault.service';
import { validateMapDocument, type MapDocument, type ContentNode } from './lib/content-map';
@Component({
  selector: 'app-ai-map',
  imports: [FormsModule],
  template: ` @if (auth.account() && vault.kind() === 'server') {
      <button type="button" (click)="open()">AI map</button>
    }
    @if (opened()) {
      <section class="ai-panel" role="dialog" aria-label="Optional map AI">
        <button type="button" (click)="opened.set(false)">Close</button>
        <h3>Optional map AI</h3>
        <p>
          Local maps are free and stay in your vault. AI sends up to 24,000 characters from the
          selected map to OpenAI using your key. Model: gpt-6-luna. Requests are not stored by the
          Responses API. Preview before applying.
        </p>
        <p>
          {{ settings()?.keyConfigured ? 'API key configured' : 'No API key' }} ·
          {{ settings()?.attempts ?? 0 }} / 20 attempts today
        </p>
        <label><input type="checkbox" [(ngModel)]="enabled" /> Enable AI maps</label>
        <label
          >OpenAI API key<input
            type="password"
            autocomplete="off"
            [(ngModel)]="key"
            placeholder="Enter privately; never paste into chat"
        /></label>
        <button type="button" [disabled]="busy()" (click)="saveSettings()">Save settings</button
        ><button type="button" [disabled]="busy()" (click)="saveSettings(true)">Remove key</button>
        <button type="button" [disabled]="busy() || !enabled" (click)="suggest()">
          Generate preview
        </button>
        <p role="status">{{ message() }}</p>
        @if (proposal(); as doc) {
          <h4>Proposed structure</h4>
          <pre>{{ outline(doc.root) }}</pre>
          <p>This saves a separate map. Your notes stay intact.</p>
          <button type="button" [disabled]="busy()" (click)="apply()">Apply as a new map</button>
        }
      </section>
    }`,
  styles: `
    .ai-panel {
      position: fixed;
      inset: 10% 10%;
      overflow: auto;
      z-index: 150;
      background: var(--bg, #fff);
      color: var(--text, #37352f);
      padding: 20px;
      box-shadow: 0 0 30px #0005;
      border-radius: 12px;
      max-width: 650px;
      margin: auto;
    }
    .ai-panel label {
      display: block;
      margin: 12px 0;
    }
    .ai-panel input[type='password'] {
      display: block;
      width: 100%;
      min-height: 44px;
      box-sizing: border-box;
    }
    button {
      min-height: 44px;
    }
    pre {
      white-space: pre-wrap;
    }
    @media (max-width: 767px) {
      .ai-panel {
        inset: 10px 10px 70px;
      }
    }
  `,
})
export class AiMapComponent {
  readonly path = input.required<string>();
  protected readonly vault = inject(VaultService);
  protected readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  protected readonly opened = signal(false);
  protected readonly settings = signal<any>(null);
  protected readonly busy = signal(false);
  protected readonly message = signal('');
  protected readonly proposal = signal<MapDocument | null>(null);
  protected key = '';
  protected enabled = false;
  protected async open() {
    this.opened.set(true);
    try {
      const s = await this.api.content<any>('ai/settings');
      this.settings.set(s);
      this.enabled = s.enabled;
    } catch (e) {
      this.message.set((e as Error).message);
    }
  }
  protected async saveSettings(remove = false) {
    this.busy.set(true);
    try {
      this.settings.set(
        await this.api.content(
          'ai/settings',
          { enabled: this.enabled, apiKey: this.key || null, removeKey: remove },
          'PUT',
        ),
      );
      this.key = '';
      this.message.set('Settings saved.');
    } catch (e) {
      this.message.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
  protected async suggest() {
    this.busy.set(true);
    this.proposal.set(null);
    try {
      const d = await this.api.content('maps/suggest', {
        path: this.path(),
        vault: this.vault.name(),
      });
      this.proposal.set(validateMapDocument(d));
      this.message.set('Review this proposal before applying.');
    } catch (e) {
      this.message.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
  protected outline(n: ContentNode, depth = 0): string {
    return (
      '  '.repeat(depth) +
      '• ' +
      n.label +
      '\n' +
      n.children.map((c) => this.outline(c, depth + 1)).join('')
    );
  }
  protected async apply() {
    const d = this.proposal();
    if (!d) return;
    this.busy.set(true);
    try {
      const path = d.sourcePath.replace(/\.[^/.]+$/, '') + ' AI ' + Date.now() + '.mindmap.json';
      await this.api.content('maps/save', {
        path,
        mapJson: JSON.stringify(d),
        expectedRevision: null,
        vault: this.vault.name(),
      });
      await this.vault.refresh();
      this.message.set('Saved ' + path);
      this.proposal.set(null);
    } catch (e) {
      this.message.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
