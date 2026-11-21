import { Component, inject, input, signal } from '@angular/core';
import { VaultService } from './vault.service';
import { parseDocument, runDocumentAction } from './lib/connected-document';
import { parseDatabase, type DbProperty } from './lib/database';
@Component({
  selector: 'app-database-button',
  template: `<button
      type="button"
      [disabled]="busy() || !vault.writable() || !property().action"
      (click)="run()"
    >
      {{ confirm() ? 'Confirm move to trash' : property().action?.label || property().name }}
    </button>
    @if (confirm()) {
      <button type="button" (click)="confirm.set(false)">Cancel</button>
    }
    @if (error()) {
      <small role="alert">{{ error() }}</small>
    }`,
  styles: `
    button {
      min-height: 44px;
      max-width: 100%;
      white-space: normal;
      color: var(--accent);
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--stage);
      padding: 6px 12px;
    }
    small {
      display: block;
      color: var(--danger);
    }
  `,
})
export class DatabaseButtonComponent {
  readonly property = input.required<DbProperty>();
  readonly rowId = input.required<string>();
  readonly databasePath = input.required<string>();
  protected readonly vault = inject(VaultService);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly confirm = signal(false);
  private key?: string;
  protected async run() {
    const config = this.property().action;
    if (!config || !this.vault.writable() || this.busy()) return;
    this.busy.set(true);
    try {
      await this.vault.flushEditors(config.page);
      const source = await this.vault.ensureText(config.page),
        d = parseDocument(source),
        a = d.actions.find((a) => a.id === config.id);
      if (!a) throw Error('Button action does not exist.');
      if (a.target !== this.databasePath())
        throw Error('Database buttons must target their current database.');
      if (a.operations.some((op) => op.kind.startsWith('trash-')) && !this.confirm()) {
        this.confirm.set(true);
        return;
      }
      const databases = Object.fromEntries(
        await Promise.all(
          Object.values(d.bindings).map(async (path) => [
            path,
            parseDatabase(await this.vault.ensureText(path)),
          ]),
        ),
      );
      const path = a.target,
        target = await this.vault.ensureText(path);
      this.key ??= crypto.randomUUID();
      const next = runDocumentAction(
        d,
        a.id,
        target,
        { rowId: this.rowId() },
        this.key,
        new Date().toISOString(),
        databases,
      );
      await this.vault.writeText(path, next, 'database-button');
      if (this.vault.text(path) !== next) throw Error('Could not save action; retry safely.');
      this.key = undefined;
      this.confirm.set(false);
      this.error.set('');
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set(false);
    }
  }
}
