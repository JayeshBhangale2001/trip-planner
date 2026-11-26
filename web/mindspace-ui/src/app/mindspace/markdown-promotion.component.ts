import { normalizePath } from './lib/paths';
import { Component, ElementRef, ViewChild, inject, input, output, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { VaultApi } from './vault-api';
import { VaultService } from './vault.service';
import { promoteMarkdown, type MarkdownPromotion } from './lib/markdown-promotion';
import { parseDocument, serializeDocument } from './lib/connected-document';
import { safeVaultPath } from './lib/database';
interface Preview extends MarkdownPromotion {
  sourcePath: string;
  sourceRevision?: number;
  destination: string;
}
@Component({
  selector: 'app-markdown-promotion',
  template: ` <button type="button" [disabled]="!vault.writable() || busy()" (click)="show()">
      Create interactive copy
    </button>
    <dialog #modal aria-labelledby="promotion-title" (cancel)="$event.preventDefault(); close()">
      <header>
        <h2 id="promotion-title">Create an interactive copy</h2>
        <button
          type="button"
          aria-label="Close promotion preview"
          [disabled]="busy()"
          (click)="close()"
        >
          Close
        </button>
      </header>
      <p>
        Your original Markdown stays unchanged. The copy supports interactive blocks, controls,
        formulas and embedded views.
      </p>
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
      @if (error() && preview()) {
        <button type="button" [disabled]="busy()" (click)="checkDestination()">
          Check destination
        </button>
      }
      @if (recovered()) {
        <p role="status">A page from this preview already exists. It has not been overwritten.</p>
        <button type="button" [disabled]="busy()" (click)="openRecovered()">
          Open recovered page
        </button>
      }
      @if (busy()) {
        <p role="status">{{ saving() ? 'Creating page…' : 'Preparing preview…' }}</p>
      }
      @if (preview(); as p) {
        <label
          >New page file<input
            aria-label="New page file"
            [value]="destination()"
            [disabled]="busy()"
            (input)="setDestination(value($event))"
        /></label>
        <p>
          {{ p.report.blocks }} native blocks · {{ p.report.warnings.length }} conversion notices
        </p>
        @if (p.report.warnings.length) {
          <section aria-label="Conversion notices">
            <h3>Review before creating</h3>
            @for (w of p.report.warnings; track $index) {
              <details>
                <summary>{{ w.reason }}</summary>
                <pre>{{ w.source }}</pre>
              </details>
            }
          </section>
        }
        <section aria-label="Source and result">
          <h3>Source and result</h3>
          @for (c of p.report.comparisons; track c.block) {
            <div class="comparison">
              <p>
                <strong>{{ c.type }}</strong>
                @if (c.diagram) {
                  <span>{{ c.diagram }}</span>
                }
              </p>
              @if (c.source) {
                <pre>{{ c.source }}</pre>
              }
            </div>
          }
        </section>
        <section aria-label="Promoted page outline">
          <h3>Page outline</h3>
          @for (b of p.document.blocks; track b.id) {
            <div class="preview-block">
              <small>{{ b.type }}</small><strong>{{
                b.text || b.property || (b.rich ? 'Rich content / table' : 'Divider')
              }}</strong>
              @if (b.children?.length) {
                <span>{{ b.children?.length }} nested blocks</span>
              }
            </div>
          }
        </section>
        <details>
          <summary>Original Markdown recovery copy</summary>
          <pre>{{ p.document.provenance?.source }}</pre>
        </details>
        <button
          type="button"
          [disabled]="busy() || !vault.writable() || !destination() || !!recovered()"
          (click)="save()"
        >
          Create copy
        </button>
        <button type="button" [disabled]="busy()" (click)="prepare()">Refresh preview</button>
      }
    </dialog>`,
  styles: `
    :host {
      display: contents;
    }
    button {
      font: inherit;
      min-height: 36px;
      padding: 7px 12px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--paper);
      color: var(--ink);
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    dialog {
      width: min(760px, calc(100vw - 24px));
      max-height: calc(100dvh - 24px);
      box-sizing: border-box;
      padding: 20px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--paper);
      color: var(--ink);
      overflow: auto;
    }
    dialog::backdrop {
      background: #0008;
    }
    header {
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    h2 {
      margin: 0;
    }
    label {
      display: grid;
      gap: 6px;
    }
    input {
      font: inherit;
      min-width: 0;
      padding: 10px;
      background: var(--stage);
      color: var(--ink);
      border: 1px solid var(--line);
      border-radius: 6px;
    }
    pre {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font-size: 12px;
      max-height: 240px;
      overflow: auto;
    }
    .comparison {
      display: grid;
      gap: 6px;
      margin: 8px 0;
    }
    @media (min-width: 700px) {
      .comparison {
        grid-template-columns: 120px minmax(0, 1fr);
        align-items: start;
      }
    }
    .preview-block {
      padding: 8px;
      border-bottom: 1px solid var(--line);
      display: grid;
      gap: 4px;
      overflow-wrap: anywhere;
    }
    .preview-block small {
      color: var(--muted);
    }
    [role='alert'] {
      color: var(--danger, #c33);
    }
    @media (max-width: 767px) {
      button {
        min-height: 44px;
      }
      dialog {
        padding: 14px;
      }
    }
  `,
})
export class MarkdownPromotionComponent {
  readonly path = input.required<string>();
  readonly opened = output<string>();
  protected readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  @ViewChild('modal') private modal?: ElementRef<HTMLDialogElement>;
  protected readonly preview = signal<Preview | null>(null);
  protected readonly destination = signal('');
  protected readonly busy = signal(false);
  protected readonly saving = signal(false);
  protected readonly recovered = signal('');
  protected readonly error = signal('');
  private scope = '';
  private scopeContext = 0;
  private scopeAccount = 0;
  private sameContext(): boolean { return this.scope === this.vault.name() && this.scopeContext === this.vault.contextId() && this.scopeAccount === this.auth.contextId(); }
  private sourcePath = '';
  protected setDestination(value: string) {
    this.destination.set(value);
    this.recovered.set('');
  }
  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
  protected show() {
    this.preview.set(null);
    this.recovered.set('');
    this.error.set('');
    this.scope = this.vault.name();
    this.scopeContext = this.vault.contextId();
    this.scopeAccount = this.auth.contextId();
    this.sourcePath = this.path();
    this.modal?.nativeElement.showModal();
    void this.prepare();
  }
  protected close() {
    if (this.busy()) return;
    this.modal?.nativeElement.close();
    this.preview.set(null);
  }
  protected async prepare() {
    this.busy.set(true);
    this.saving.set(false);
    this.recovered.set('');
    this.error.set('');
    try {
      if (!this.sameContext())
        throw Error('Vault changed. Close and reopen the preview.');
      await this.vault.flushEditors(this.sourcePath);
      if (this.vault.dirty(this.sourcePath))
        throw Error('Save or recover the source draft before promotion.');
      let p: Preview;
      if (this.vault.kind() === 'server')
        p = await this.api.content<Preview>('documents/promotion/preview', {
          path: this.sourcePath,
          vault: this.scope,
        });
      else {
        const source = await this.vault.ensureText(this.sourcePath),
          result = promoteMarkdown(
            source,
            this.sourcePath,
            crypto.randomUUID(),
            this.vault.filePaths(),
          );
        p = {
          ...result,
          sourcePath: this.sourcePath,
          destination: this.sourcePath.replace(/\.md$/i, '.mindpage.json'),
        };
      }
      if (!this.sameContext())
        throw Error('Vault changed. Reopen the preview.');
      this.preview.set(p);
      this.destination.set(p.destination);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
  protected async save() {
    const p = this.preview(),
      target = this.destination().trim();
    if (!p || this.busy()) return;
    this.busy.set(true);
    this.saving.set(true);
    this.error.set('');
    try {
      if (!this.sameContext())
        throw Error('The open vault changed. Close and reopen this window.');
      if (!this.vault.writable())
        throw Error('This vault is read-only. Creating a copy requires edit access.');
      if (
        !safeVaultPath(target) ||
        normalizePath(target) !== target ||
        !target.toLowerCase().endsWith('.mindpage.json')
      )
        throw Error('Choose a relative .mindpage.json destination.');
      if (this.vault.kind() === 'server')
        await this.api.content('documents/promote', {
          path: p.sourcePath,
          destination: target,
          expectedSourceRevision: p.sourceRevision,
          identity: p.document.id,
          vault: this.scope,
        });
      else {
        await this.vault.flushEditors(p.sourcePath);
        if (
          this.vault.dirty(p.sourcePath) ||
          this.vault.text(p.sourcePath) !== p.document.provenance?.source
        )
          throw Error('Source changed. Refresh preview before creating.');
        await this.vault.createOnlyFile(target, serializeDocument(p.document));
      }
      if (!this.sameContext())
        throw Error('The page was created in the original vault. Return there to open it.');
      if (this.vault.kind() === 'server') {
        const file = await this.api.file(this.scope, target),
          text = new TextDecoder().decode(file.bytes);
        const created = parseDocument(text);
        if (
          created.id !== p.document.id ||
          created.provenance?.source !== p.document.provenance?.source
        )
          throw Error('The created page changed before opening. Check the destination.');
        this.vault.acceptCreatedText(target, text, file.revision, this.scopeContext);
      }
      await this.vault.ensureText(target);
      this.modal?.nativeElement.close();
      this.opened.emit(target);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
      this.saving.set(false);
    }
  }
  protected async checkDestination() {
    const p = this.preview(),
      target = this.destination().trim();
    if (!p || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (!this.sameContext() || !safeVaultPath(target))
        throw Error('Vault or destination changed. Reopen the preview.');
      const server = this.vault.kind() === 'server';
      if (!server) await this.vault.refresh();
      const file = server ? await this.api.file(this.scope, target) : null,
        source = file ? new TextDecoder().decode(file.bytes) : await this.vault.ensureText(target),
        d = parseDocument(source);
      if (!this.sameContext())
        throw Error('Vault changed. Reopen the preview.');
      if (
        d.id !== p.document.id ||
        d.provenance?.source !== p.document.provenance?.source ||
        d.provenance?.path !== p.sourcePath
      )
        throw Error('An unrelated page exists at this destination. Keep it and choose a new path.');
      if (file) this.vault.acceptCreatedText(target, source, file.revision, this.scopeContext);
      this.recovered.set(target);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
  protected async openRecovered() {
    const target = this.recovered();
    if (!target || this.busy()) return;
    this.busy.set(true);
    try {
      if (!this.sameContext())
        throw Error('Vault changed. Reopen the preview.');
      await this.vault.ensureText(target);
      if (!this.sameContext())
        throw Error('Vault changed. Reopen the preview.');
      this.modal?.nativeElement.close();
      this.opened.emit(target);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
