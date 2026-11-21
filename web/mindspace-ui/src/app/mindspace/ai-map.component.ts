import { Component, ElementRef, effect, inject, input, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from './auth.service';
import { VaultApi } from './vault-api';
import { VaultService } from './vault.service';
import { validateMapDocument, type MapDocument, type ContentNode } from './lib/content-map';
@Component({
  selector: 'app-ai-map',
  imports: [FormsModule],
  template: ` @if (auth.account() && vault.kind() === 'server') {
      <button type="button" class="view-control" (click)="open()">AI map</button>
    }
    @if (opened()) {
      <dialog #panel class="ai-panel" aria-label="Optional map AI" (cancel)="close()">
        <button type="button" (click)="close()">Close</button>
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
        <label class="ai-enable"
          ><input type="checkbox" [(ngModel)]="enabled" [disabled]="busy()" /> Enable AI maps</label
        >
        <label
          >OpenAI API key<input
            type="password"
            autocomplete="off"
            [(ngModel)]="key"
            [disabled]="busy()"
            placeholder="Enter privately; never paste into chat"
        /></label>
        <button type="button" [disabled]="busy()" (click)="saveSettings()">Save settings</button
        ><button type="button" [disabled]="busy()" (click)="saveSettings(true)">Remove key</button>
        <button
          type="button"
          [disabled]="
            busy() || !enabled || !settings()?.enabled || !settings()?.keyConfigured || !!key.trim()
          "
          (click)="suggest()"
        >
          Generate preview
        </button>
        <p class="ai-hint">Save your settings and a key before generating a preview.</p>
        <p role="status">{{ message() }}</p>
        @if (proposal(); as doc) {
          <h4>Proposed structure</h4>
          <pre>{{ outline(doc.root) }}</pre>
          <p>This saves a separate map. Your notes stay intact.</p>
          <button type="button" [disabled]="busy()" (click)="apply()">Apply as a new map</button>
        }
      </dialog>
    }`,
  styles: `
    .ai-panel::backdrop {
      background: #0006;
    }
    .ai-panel {
      border: 1px solid var(--line);
      box-sizing: border-box;
      width: min(650px, 80vw);
      max-height: 80dvh;
    }
    .ai-enable {
      display: flex !important;
      align-items: center;
      gap: 10px;
    }
    .ai-panel input[type='checkbox'] {
      width: 18px !important;
      height: 18px;
      min-height: 18px;
      flex: none;
      padding: 0;
    }
    .ai-panel button {
      border: 1px solid var(--line);
      background: var(--card);
      color: var(--ink);
      border-radius: 7px;
      padding: 8px 12px;
      margin: 4px 6px 4px 0;
      cursor: pointer;
    }
    .ai-panel button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .ai-panel h3 {
      font-size: 1.2rem;
    }
    .ai-hint {
      font-size: 0.85rem;
      color: var(--muted);
    }
    .ai-panel {
      position: fixed;
      inset: 10% 10%;
      overflow: auto;
      z-index: 150;
      background: var(--stage);
      color: var(--ink);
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
        width: calc(100vw - 20px);
        max-height: calc(100dvh - 20px);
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
  private readonly panel = viewChild<ElementRef<HTMLDialogElement>>('panel');
  constructor() {
    effect(() => {
      const dialog = this.panel()?.nativeElement;
      if (dialog && !dialog.open) dialog.showModal();
    });
  }
  protected close() {
    this.panel()?.nativeElement.close();
    this.key = '';
    this.opened.set(false);
  }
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
          { enabled: this.enabled, apiKey: remove ? null : this.key || null, removeKey: remove },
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
