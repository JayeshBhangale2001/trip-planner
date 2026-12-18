import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { VaultApi } from './vault-api';
import { VaultService } from './vault.service';
import { bulkEditable } from './lib/database-bulk-edit';
import type { Database } from './lib/database';
import { formatFormula, type FormulaValue } from './lib/formula';

interface Preview {
  revision: number; selected: number; changed: number;
  edits: { propertyId: string; property: string; value: FormulaValue }[];
  samples: { id: string; label?: string; changes: { propertyId: string; property: string; before: FormulaValue; after: FormulaValue }[] }[];
  operations: { kind: string; path: string; text: string; expectedRevision: number }[];
}
interface Plan { preview: Preview; key: string; context: number; account: number; vault: string; path: string; before: string; ids: string; attempted: boolean }
interface Receipt { key: string; files: { path: string; revision: number }[]; afterText?: string; beforeText?: string; changed?: number }
interface Undone { key: string; context: number; account: number; vault: string; path: string; beforeText: string; afterText: string; changed: number; expectedRevision: number | null; attempted: boolean }

@Component({
  selector: 'app-database-bulk-edit',
  template: `
    @if (vault.kind() === 'server' && vault.writable() && !readonly()) {
      <details>
        <summary>Bulk edit selected records ({{ ids().length }})</summary>
        <div class="bulk-panel">
          <p>Set up to 10 properties for up to 500 selected records. Preview first; nothing changes until Apply.</p>
          @for (row of edits(); track $index) {
            <label>Property{{ $index ? ' ' + ($index + 1) : '' }}
              <select [attr.aria-label]="$index ? 'Bulk edit property ' + ($index + 1) : 'Bulk edit property'" [value]="row.property" [disabled]="busy()" (change)="changeEdit($index, 'property', $any($event.target).value)">
                <option value="">Choose a property</option>
                @for (prop of properties(); track prop.id) { <option [value]="prop.id">{{ prop.name }} ({{ prop.type }})</option> }
              </select>
            </label>
            <label>New value{{ $index ? ' ' + ($index + 1) : '' }}
              <input [attr.aria-label]="$index ? 'Bulk edit value ' + ($index + 1) : 'Bulk edit value'" [value]="row.text" [disabled]="busy()" maxlength="10000" (input)="changeEdit($index, 'text', $any($event.target).value)" />
            </label>
            @if (edits().length > 1) { <button type="button" [disabled]="busy()" (click)="removeEdit($index)">Remove property {{ $index + 1 }}</button> }
          }
          <button type="button" [disabled]="busy() || edits().length >= 10" (click)="addEdit()">Add another property</button>
          <p>Use existing options, comma-separated multi-select values, true/false for checkboxes, or an ISO date. Empty clears a value except the record name; use false to clear a checkbox.</p>
          <button type="button" [disabled]="busy() || blocked() || !ids().length || !edits().length" (click)="prepare()">Preview bulk edit</button>
          @if (plan(); as p) {
            <section aria-label="Bulk edit preview">
              <p>{{ p.preview.changed }} of {{ p.preview.selected }} records will change · @for (edit of p.preview.edits; track edit.propertyId) { <span>{{ edit.property }} → {{ display(edit.value) }} </span> }</p>
              <ul>@for (sample of p.preview.samples; track sample.id) { <li>{{ sample.label || sample.id }}: @for (change of sample.changes; track change.propertyId) { <span>{{ change.property }}: {{ display(change.before) }} → {{ display(change.after) }}; </span> }</li> }</ul>
              @if (p.preview.changed > p.preview.samples.length) { <p>Showing the first {{ p.preview.samples.length }} changes.</p> }
              <button type="button" [disabled]="busy() || blocked() || !p.preview.changed" (click)="apply()">{{ p.attempted ? 'Retry same bulk edit' : 'Apply bulk edit' }}</button>
            </section>
          }
          @if (receipt(); as r) { <button type="button" [disabled]="busy() || blocked()" (click)="undo(r)">Undo last bulk edit</button> }
          @if (undone(); as u) { <button type="button" [disabled]="busy() || blocked()" (click)="redo(u)">{{ u.attempted ? 'Retry redo bulk edit' : 'Redo bulk edit' }}</button> }
          @if (error()) { <p role="alert">{{ error() }}</p> }
          @if (status()) { <p role="status">{{ status() }}</p> }
        </div>
      </details>
    }
  `,
  styles: `
    :host { display:block; min-width:0; margin:8px 0; }
    summary { cursor:pointer; padding:10px 4px; }
    .bulk-panel { display:grid; gap:10px; padding:12px; border:1px solid var(--border,#555); border-radius:8px; max-width:650px; }
    label { display:grid; gap:6px; min-width:0; }
    input,select,button { font:inherit; max-width:100%; min-width:0; min-height:40px; }
    input,select { width:100%; box-sizing:border-box; }
    button { padding:8px 12px; border:1px solid var(--border,#aaa); border-radius:6px; background:var(--stage,#fff); color:inherit; cursor:pointer; }
    button:disabled { opacity:.5; cursor:default; }
    input,select { padding:8px; border:1px solid var(--border,#aaa); border-radius:6px; background:var(--stage,#fff); color:inherit; }
    p,li { overflow-wrap:anywhere; margin:0; }
    [role=alert] { color:var(--danger,#b42318); }
    ul { max-height:180px; overflow:auto; padding-left:22px; }
  `,
})
export class DatabaseBulkEditComponent {
  readonly path = input.required<string>();
  readonly database = input.required<Database>();
  readonly ids = input.required<string[]>();
  readonly readonly = input(false);
  readonly blocked = input(false);
  readonly busyChange = output<boolean>();
  protected readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  protected readonly properties = computed(() => this.database().properties.filter(bulkEditable));
  protected readonly edits = signal<{ property: string; text: string }[]>([{ property: '', text: '' }]);
  protected readonly undone = signal<Undone | null>(null);
  protected readonly plan = signal<Plan | null>(null);
  protected readonly receipt = signal<Receipt | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly status = signal('');
  protected readonly display = formatFormula;
  constructor() {
    effect(() => {
      this.path(); this.vault.contextId(); this.auth.contextId();
      this.plan.set(null); this.receipt.set(null); this.undone.set(null); this.edits.set([{ property: '', text: '' }]); this.error.set(''); this.status.set('');
    });
  }
  protected changeEdit(index: number, field: 'property' | 'text', value: string): void {
    this.edits.update(rows => rows.map((row, i) => i === index ? { ...row, [field]: value } : row));
    this.plan.set(null); this.undone.set(null); this.error.set('');
  }
  protected addEdit(): void {
    if (this.busy() || this.edits().length >= 10) return;
    this.edits.update(rows => [...rows, { property: '', text: '' }]);
    this.plan.set(null); this.error.set('');
  }
  protected removeEdit(index: number): void {
    if (this.busy()) return;
    this.edits.update(rows => rows.filter((_, i) => i !== index));
    this.plan.set(null); this.undone.set(null); this.error.set('');
  }
  private writable(): void {
    if (this.readonly() || !this.vault.writable() || this.blocked() || this.vault.dirty(this.path()))
      throw Error('Save or resolve pending edits before bulk editing. Edit access is required.');
  }
  private same(p: Plan): boolean { return p.context === this.vault.contextId() && p.account === this.auth.contextId() && p.path === this.path() && p.vault === this.vault.name(); }
  private setBusy(value: boolean): void { this.busy.set(value); this.busyChange.emit(value); }
  protected async prepare(): Promise<void> {
    if (this.busy()) return;
    this.error.set(''); this.status.set(''); this.plan.set(null);
    try {
      this.writable();
      const context = this.vault.contextId(), account = this.auth.contextId(), path = this.path(), vault = this.vault.name();
      const ids = JSON.stringify(this.ids()), before = this.vault.text(path);
      this.setBusy(true);
      const preview = await this.api.content<Preview>('databases/bulk-edits-preview', { path, vault, ids: JSON.parse(ids), edits: this.edits().map(row => ({ propertyId: row.property, text: row.text })) });
      const plan = { preview, key: 'bulk-' + crypto.randomUUID(), context, account, path, vault, before, ids, attempted: false };
      if (!this.same(plan)) return;
      if (preview.revision !== this.vault.revision(path) || before !== this.vault.text(path)) throw Error('The database changed. Wait for sync, then preview again.');
      this.plan.set(plan);
    } catch (e) { this.error.set((e as Error).message); }
    finally { this.setBusy(false); }
  }
  protected async apply(): Promise<void> {
    const p = this.plan();
    if (!p || this.busy()) return;
    this.error.set('');
    try {
      this.writable();
      if (!this.same(p)) throw Error('The open vault or page changed. Preview again.');
      if (!p.attempted && (p.ids !== JSON.stringify(this.ids()) || p.before !== this.vault.text(p.path) || p.preview.revision !== this.vault.revision(p.path)))
        throw Error('The selection or database changed. Preview again.');
      if (!p.preview.changed) return;
      p.attempted = true;
      this.setBusy(true);
      const result = await this.api.submitCommand(p.vault, p.key, p.preview.operations) as Receipt;
      if (!this.same(p)) return;
      const file = result.files.find(f => f.path === p.path);
      if (!file) throw Error('Command returned no database receipt. Retry the same bulk edit.');
      if (this.vault.revision(p.path) <= file.revision && !this.vault.dirty(p.path))
        this.vault.acceptCreatedText(p.path, p.preview.operations[0]!.text, file.revision, p.context);
      this.receipt.set({ ...result, afterText: p.preview.operations[0]!.text, beforeText: p.before, changed: p.preview.changed }); this.undone.set(null); this.plan.set(null);
      this.status.set('Updated ' + p.preview.changed + ' records. Newer remote edits, if any, are preserved.');
    } catch (e) { this.error.set((e as Error).message); }
    finally { this.setBusy(false); }
  }
  protected async undo(receipt: Receipt): Promise<void> {
    if (this.busy()) return;
    this.error.set('');
    try {
      this.writable();
      const context = this.vault.contextId(), account = this.auth.contextId(), path = this.path(), vault = this.vault.name();
      this.setBusy(true);
      await this.api.content('vault/commands/undo?vault=' + encodeURIComponent(vault) + '&key=' + encodeURIComponent(receipt.key), {});
      const file = await this.api.file(vault, path);
      if (context !== this.vault.contextId() || account !== this.auth.contextId() || path !== this.path()) return;
      if (this.vault.revision(path) <= file.revision) this.vault.acceptCreatedText(path, new TextDecoder().decode(file.bytes), file.revision, context);
      this.receipt.set(null);
      if (receipt.afterText && receipt.beforeText)
        this.undone.set({ key: 'bulk-redo-' + crypto.randomUUID(), context, account, vault, path, beforeText: receipt.beforeText, afterText: receipt.afterText, changed: receipt.changed ?? 0, expectedRevision: null, attempted: false });
      this.status.set('Bulk edit undone.');
    } catch (e) { this.error.set((e as Error).message); }
    finally { this.setBusy(false); }
  }
  protected async redo(u: Undone): Promise<void> {
    if (this.busy()) return;
    this.error.set(''); this.status.set('');
    try {
      this.writable();
      if (u.context !== this.vault.contextId() || u.account !== this.auth.contextId() || u.path !== this.path() || u.vault !== this.vault.name())
        throw Error('The open vault or page changed. Preview again.');
      if (!u.attempted) {
        if (this.vault.text(u.path) !== u.beforeText) { this.undone.set(null); throw Error('The database changed since undo. Redo is unavailable; preview again.'); }
        u.expectedRevision = this.vault.revision(u.path);
      }
      u.attempted = true; this.undone.set({ ...u });
      this.setBusy(true);
      const result = await this.api.submitCommand(u.vault, u.key, [{ kind: 'update', path: u.path, text: u.afterText, expectedRevision: u.expectedRevision! }]) as Receipt;
      if (u.context !== this.vault.contextId() || u.account !== this.auth.contextId() || u.path !== this.path()) return;
      const file = result.files.find(f => f.path === u.path);
      if (!file) throw Error('Command returned no redo receipt. Retry the same redo.');
      if (this.vault.revision(u.path) <= file.revision && !this.vault.dirty(u.path))
        this.vault.acceptCreatedText(u.path, u.afterText, file.revision, u.context);
      this.receipt.set({ ...result, afterText: u.afterText, beforeText: u.beforeText, changed: u.changed });
      this.undone.set(null);
      this.status.set('Bulk edit redone.');
    } catch (e) { this.error.set((e as Error).message); }
    finally { this.setBusy(false); }
  }
}
