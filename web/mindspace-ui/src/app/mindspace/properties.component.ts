import { Component, computed, inject, input, signal } from '@angular/core';
import { IconComponent } from './icon.component';
import { patchFrontmatterProperty, frontmatterTags, parseFrontmatter, parsePropertyInput, type FrontmatterValue } from './lib/frontmatter';
import { isMarkdownPath } from './lib/paths';
import { parseRecordBinding } from './lib/record-header';
import { VaultService } from './vault.service';

@Component({
  selector: 'app-properties',
  imports: [IconComponent],
  template: `
    <section class="properties" aria-label="Properties" [class.is-collapsed]="collapsed()">
      <button type="button" class="prop-toggle" (click)="toggle()">
        <app-icon [name]="collapsed() ? 'chevron-right' : 'chevron-down'" />
        <span>Properties</span>
        @if (rows().length) { <small>{{ rows().length }}</small> }
      </button>
      @if (!collapsed() && (rows().length || adding())) {
        @for (row of rows(); track row.key) {
          <label class="property">
            <span>{{ row.key }}</span>
            @if (row.list) {
              <input [value]="row.display" (change)="commit(row.key, $any($event.target).value, true)" [disabled]="!writable()" />
            } @else {
              <input [value]="row.display" (change)="commit(row.key, $any($event.target).value, false)" [disabled]="!writable()" />
            }
            @if (writable()) {
              <button type="button" class="icon-btn" (click)="remove(row.key)" aria-label="Remove property">×</button>
            }
          </label>
        }
        @if (adding() && writable()) {
          <form class="property property-add" (submit)="add($event)">
            <input name="key" placeholder="property" required />
            <input name="value" placeholder="value" />
            <button type="submit" class="icon-btn">Add</button>
            <button type="button" class="icon-btn" (click)="adding.set(false)">Cancel</button>
          </form>
        }
      }
      @if (!collapsed() && writable() && markdown() && !adding()) {
        <button type="button" class="quiet property-add-btn" (click)="adding.set(true)">Add property</button>
      }
    </section>
  `
})
export class PropertiesComponent {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  private readonly vault = inject(VaultService);
  protected readonly collapsed = signal(localStorage.getItem('mindspace-properties-collapsed') !== '0');
  protected readonly adding = signal(false);
  protected readonly writable = computed(() => this.vault.writable() && !this.readonly());
  protected readonly markdown = computed(() => isMarkdownPath(this.path()));
  protected readonly rows = computed(() => {
    if (!this.markdown()) return [];
    const data = parseFrontmatter(this.vault.text(this.path())).data;
    const binding = parseRecordBinding(this.vault.text(this.path()));
    return Object.entries(data)
      .filter(([key]) => !binding || (key !== 'database' && key !== 'record'))
      .map(([key, value]) => ({
        key,
        list: Array.isArray(value) || key === 'tags' || key === 'tag',
        display: displayValue(value)
      }));
  });

  protected async commit(key: string, raw: string, list: boolean): Promise<void> {
    await this.vault.flushEditors(this.path());
    if (this.vault.conflict()?.path === this.path() || this.vault.saveState() === 'error') return;
    void this.vault.writeText(this.path(), patchFrontmatterProperty(this.vault.text(this.path()), key, parsePropertyInput(raw, list || key === 'tags' || key === 'tag')), 'properties');
  }

  protected async remove(key: string): Promise<void> {
    await this.vault.flushEditors(this.path());
    if (this.vault.conflict()?.path === this.path() || this.vault.saveState() === 'error') return;
    void this.vault.writeText(this.path(), patchFrontmatterProperty(this.vault.text(this.path()), key), 'properties');
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const data = new FormData(form);
    const key = String(data.get('key') ?? '').trim();
    const value = String(data.get('value') ?? '');
    if (!/^[A-Za-z0-9_-]+$/.test(key)) return;
    await this.vault.flushEditors(this.path());
    if (this.vault.conflict()?.path === this.path() || this.vault.saveState() === 'error') return;
    void this.vault.writeText(this.path(), patchFrontmatterProperty(this.vault.text(this.path()), key, parsePropertyInput(value, key === 'tags' || key === 'tag')), 'properties');
    this.adding.set(false);
  }

  protected toggle(): void {
    this.collapsed.update((collapsed) => !collapsed);
    localStorage.setItem('mindspace-properties-collapsed', this.collapsed() ? '1' : '0');
  }

  protected tagList(): string[] {
    return frontmatterTags(parseFrontmatter(this.vault.text(this.path())).data);
  }
}

function displayValue(value: FrontmatterValue): string {
  return Array.isArray(value) ? value.join(', ') : String(value);
}
