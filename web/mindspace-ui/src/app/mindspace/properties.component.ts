import { Component, computed, inject, input, signal } from '@angular/core';
import { applyFrontmatter, frontmatterTags, parseFrontmatter, parsePropertyInput, type FrontmatterValue } from './lib/frontmatter';
import { isMarkdownPath } from './lib/paths';
import { VaultService } from './vault.service';

@Component({
  selector: 'app-properties',
  template: `
    @if (rows().length || adding()) {
      <section class="properties" aria-label="Properties">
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
        @if (adding()) {
          <form class="property property-add" (submit)="add($event)">
            <input name="key" placeholder="property" required />
            <input name="value" placeholder="value" />
            <button type="submit" class="icon-btn">Add</button>
            <button type="button" class="icon-btn" (click)="adding.set(false)">Cancel</button>
          </form>
        }
      </section>
    }
    @if (writable() && markdown() && !adding()) {
      <button type="button" class="quiet property-add-btn" (click)="adding.set(true)">Add property</button>
    }
  `
})
export class PropertiesComponent {
  readonly path = input.required<string>();
  private readonly vault = inject(VaultService);
  protected readonly adding = signal(false);
  protected readonly writable = this.vault.writable;
  protected readonly markdown = computed(() => isMarkdownPath(this.path()));
  protected readonly rows = computed(() => {
    if (!this.markdown()) return [];
    const data = parseFrontmatter(this.vault.text(this.path())).data;
    return Object.entries(data).map(([key, value]) => ({
      key,
      list: Array.isArray(value) || key === 'tags' || key === 'tag',
      display: displayValue(value)
    }));
  });

  protected commit(key: string, raw: string, list: boolean): void {
    const parsed = parseFrontmatter(this.vault.text(this.path()));
    parsed.data[key] = parsePropertyInput(raw, list || key === 'tags' || key === 'tag');
    void this.vault.writeText(this.path(), applyFrontmatter(this.vault.text(this.path()), parsed.data), 'properties');
  }

  protected remove(key: string): void {
    const parsed = parseFrontmatter(this.vault.text(this.path()));
    delete parsed.data[key];
    void this.vault.writeText(this.path(), applyFrontmatter(this.vault.text(this.path()), parsed.data), 'properties');
  }

  protected add(event: Event): void {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const data = new FormData(form);
    const key = String(data.get('key') ?? '').trim();
    const value = String(data.get('value') ?? '');
    if (!/^[A-Za-z0-9_-]+$/.test(key)) return;
    const parsed = parseFrontmatter(this.vault.text(this.path()));
    parsed.data[key] = parsePropertyInput(value, key === 'tags' || key === 'tag');
    void this.vault.writeText(this.path(), applyFrontmatter(this.vault.text(this.path()), parsed.data), 'properties');
    this.adding.set(false);
  }

  protected tagList(): string[] {
    return frontmatterTags(parseFrontmatter(this.vault.text(this.path())).data);
  }
}

function displayValue(value: FrontmatterValue): string {
  return Array.isArray(value) ? value.join(', ') : String(value);
}
