import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { IconComponent } from './icon.component';
import { VaultService } from './vault.service';
import {
  calculated,
  databaseEvaluator,
  formatDateValue,
  formatNumberValue,
  parseCell,
  parseDatabase,
  serializeDatabase,
  validateCellValue,
  type Database,
  type DbProperty,
  type DbRow,
} from './lib/database';
import { formatFormula, type FormulaValue } from './lib/formula';
import { parseRecordBinding, groupRecordProperties, findRecord } from './lib/record-header';
import { propertyIcon, statusTone } from './lib/presentation';

/**
 * Live properties header for a full record page (P-03 follow-up).
 * Renders only when the page carries a database/record frontmatter binding;
 * the bound database is read live from the vault and edits commit through the
 * same fresh-parse -> validate -> write path the database view uses.
 */
@Component({
  selector: 'app-record-header',
  imports: [FormsModule, NgTemplateOutlet, IconComponent],
  styles: [`
    .record-header { display: grid; gap: 10px; padding: 12px 0; }
    .record-header .record-property { display: grid; grid-template-columns: 160px 1fr; gap: 8px; align-items: center; }
    .record-header .record-property > span { display: inline-flex; gap: 6px; align-items: center; color: var(--muted); font-size: 13px; }
    .record-header .peek-sidebar-title { margin: 6px 0 0; font-size: 12px; color: var(--muted); }
    .record-header .readonly-hint { color: var(--muted); font-size: 12px; margin-left: 6px; }
    .record-header .multi-select-chips { display: inline-flex; flex-wrap: wrap; gap: 6px; }
    .record-header details summary { cursor: pointer; color: var(--muted); font-size: 13px; }
  `],
  template: `
    @if (binding(); as bound) {
      @if (db(); as database) {
        @if (row(); as record) {
          <section class="record-header" data-testid="record-header" aria-label="Record properties">
            @for (p of groups().header; track p.id) {
              <ng-container *ngTemplateOutlet="propertyRow; context: { $implicit: record, property: p }" />
            }
            @if (groups().sidebar.length) {
              <h3 class="peek-sidebar-title">Sidebar</h3>
              @for (p of groups().sidebar; track p.id) {
                <ng-container *ngTemplateOutlet="propertyRow; context: { $implicit: record, property: p }" />
              }
            }
            @if (groups().hidden.length) {
              <details>
                <summary>Show more</summary>
                @for (p of groups().hidden; track p.id) {
                  <ng-container *ngTemplateOutlet="propertyRow; context: { $implicit: record, property: p }" />
                }
              </details>
            }
            @if (error()) {
              <p role="alert" class="page-error">{{ error() }}</p>
            }
          </section>
        }
      }
    }
    <ng-template #propertyRow let-record let-p="property">
      <div class="record-property">
        <span><app-icon [name]="propertyIcon(p.type)" />{{ p.name }}</span>
        <ng-container *ngTemplateOutlet="cellEditor; context: { $implicit: record, property: p }" />
      </div>
    </ng-template>
    <ng-template #cellEditor let-record let-p="property">
      @if (computedProperty(p)) {
        @if (cellError(record, p); as message) {
          <output class="cell-error" [title]="message">⚠ {{ message }}</output>
        } @else {
          <output [attr.aria-label]="p.name + ' (calculated, read-only)'">{{ display(record, p) }}</output><span class="readonly-hint">Read-only</span>
        }
      } @else if (blocked()) {
        <span class="cell-text">{{ display(record, p) }}</span>
      } @else if (p.type === 'checkbox') {
        <input type="checkbox" [attr.aria-label]="p.name" [checked]="record.values[p.id] === true" (change)="setValue(record, p, $any($event.target).checked)" />
      } @else if (p.type === 'select' || p.type === 'status') {
        <select class="status-value" [attr.data-tone]="statusTone(display(record, p))" [ngModelOptions]="{ standalone: true }" [attr.aria-label]="p.name" [ngModel]="record.values[p.id] || ''" (change)="setValue(record, p, $any($event.target).value)">
          <option value="">None</option>
          @for (option of p.options || []; track option) {
            <option [value]="option">{{ option }}</option>
          }
        </select>
      } @else if (p.type === 'multi-select') {
        <span class="multi-select-chips">
          @for (option of p.options || []; track option) {
            <label class="multi-chip"><input type="checkbox" [attr.aria-label]="p.name + ' ' + option" [checked]="hasOption(record, p, option)" (change)="toggleOption(record, p, option, $any($event.target).checked)" />{{ option }}</label>
          } @empty {
            <span>None selected</span>
          }
        </span>
      } @else if (p.type === 'relation') {
        @if (relatedDb(p); as related) {
          <select multiple [attr.aria-label]="p.name" (change)="setRelation(record, p, $event)">
            @for (r of related.rows; track r.id) {
              <option [value]="r.id" [selected]="hasOption(record, p, r.id)">{{ relatedTitle(related, r) }}</option>
            }
          </select>
        } @else {
          <span class="cell-text">{{ display(record, p) }}</span>
        }
      } @else if (p.type === 'button' || p.type === 'document') {
        <span class="cell-text">{{ display(record, p) }}</span>
      } @else if (p.type === 'text') {
        <textarea [attr.rows]="p.editor === 'multiline' ? 3 : 1" [attr.aria-label]="p.name" [value]="format(record.values[p.id] ?? null)" (change)="setText(record, p, $any($event.target).value)"></textarea>
      } @else {
        <input [attr.aria-label]="p.name" [type]="p.type === 'number' ? 'number' : p.type === 'date' ? 'date' : 'text'" [attr.step]="p.type === 'number' ? 'any' : null" [value]="format(record.values[p.id] ?? null)" (change)="setText(record, p, $any($event.target).value)" />
      }
    </ng-template>
  `,
})
export class RecordHeaderComponent {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  protected readonly vault = inject(VaultService);
  protected readonly error = signal('');
  protected readonly statusTone = statusTone;
  protected readonly computedProperty = calculated;
  protected readonly propertyIcon = propertyIcon;

  protected readonly binding = computed(() => {
    this.vault.texts();
    return parseRecordBinding(this.vault.text(this.path()));
  });

  protected readonly db = computed<Database | null>(() => {
    const bound = this.binding();
    if (!bound) return null;
    try {
      return parseDatabase(this.vault.text(bound.database));
    } catch {
      return null;
    }
  });

  protected readonly row = computed<DbRow | null>(() => {
    const bound = this.binding();
    const database = this.db();
    return bound && database ? findRecord(database, bound.record) : null;
  });

  protected readonly groups = computed(() => {
    const database = this.db();
    const record = this.row();
    return database && record
      ? groupRecordProperties(database, record)
      : { header: [], sidebar: [], hidden: [] };
  });

  protected readonly blocked = computed(() => this.readonly() || !this.vault.writable());

  protected format(value: FormulaValue): string {
    return formatFormula(value);
  }

  protected hasOption(row: DbRow, p: DbProperty, option: string): boolean {
    const value = row.values[p.id];
    return Array.isArray(value) && value.includes(option);
  }

  protected relatedDb(p: DbProperty): Database | null {
    if (!p.database) return null;
    const bound = this.binding();
    if (bound && p.database === bound.database) return this.db();
    try {
      return parseDatabase(this.vault.text(p.database));
    } catch {
      return null;
    }
  }

  protected relatedTitle(db: Database, row: DbRow): string {
    const title = db.properties.find((p) => p.type === 'title');
    const value = title ? row.values[title.id] : null;
    return formatFormula(value) || 'Untitled';
  }

  protected cellError(row: DbRow, p: DbProperty): string | undefined {
    return this.evaluate(row, p).error;
  }

  protected display(row: DbRow, p: DbProperty): string {
    if (p.type === 'relation' && p.database) {
      const target = this.relatedDb(p);
      const ids = row.values[p.id];
      return (
        target?.rows
          .filter((r) => Array.isArray(ids) && ids.includes(r.id))
          .map((r) => this.relatedTitle(target, r))
          .join(', ') ?? ''
      );
    }
    const value = this.evaluate(row, p).value;
    if (p.type === 'date' && (p.dateFormat || p.includeTime || p.timeFormat || p.timeZone)) {
      if (typeof value === 'string' && Number.isFinite(Date.parse(value))) return formatDateValue(value, p);
    }
    if (p.type === 'number' && p.numberFormat && typeof value === 'number') {
      return formatNumberValue(value, p.numberFormat, p.numberScale);
    }
    return formatFormula(value);
  }

  private evaluate(row: DbRow, p: DbProperty) {
    const database = this.db();
    if (!database) return { value: row.values[p.id] ?? null };
    const bound = this.binding();
    const lookup = (path: string): Database | null => {
      if (bound && path === bound.database) return database;
      try {
        return parseDatabase(this.vault.text(path));
      } catch {
        return null;
      }
    };
    return databaseEvaluator(lookup)(bound?.database ?? '', database, row, p.id);
  }

  protected setText(row: DbRow, p: DbProperty, text: string): void {
    try {
      void this.commit(row, p, parseCell(p, text));
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  protected setValue(row: DbRow, p: DbProperty, value: FormulaValue): void {
    try {
      validateCellValue(p, value);
      void this.commit(row, p, value);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  protected toggleOption(row: DbRow, p: DbProperty, option: string, checked: boolean): void {
    const current = Array.isArray(row.values[p.id]) ? [...(row.values[p.id] as string[])] : [];
    const next = checked ? [...new Set([...current, option])] : current.filter((item) => item !== option);
    this.setValue(row, p, next);
  }

  protected setRelation(row: DbRow, p: DbProperty, event: Event): void {
    const selected = [...(event.target as HTMLSelectElement).selectedOptions].map((o) => o.value);
    this.setValue(row, p, selected);
  }

  private async commit(row: DbRow, p: DbProperty, value: FormulaValue): Promise<void> {
    const bound = this.binding();
    if (!bound || this.blocked()) return;
    this.error.set('');
    try {
      await this.vault.flushEditors(bound.database);
      const fresh = parseDatabase(this.vault.text(bound.database));
      const target = findRecord(fresh, row.id);
      if (!target) throw Error('This record no longer exists in the database.');
      target.values[p.id] = value;
      target.updated = new Date().toISOString();
      parseDatabase(serializeDatabase(fresh));
      const source = serializeDatabase(fresh);
      await this.vault.writeText(bound.database, source, 'record-header');
      if (this.vault.text(bound.database) !== source) throw Error('Could not save the record change.');
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
}
