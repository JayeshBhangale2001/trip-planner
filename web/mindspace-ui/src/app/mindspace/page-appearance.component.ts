import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { IconComponent } from './icon.component';
import { parseFrontmatter, patchFrontmatterProperty, splitFrontmatter } from './lib/frontmatter';
import { basename, isImagePath } from './lib/paths';
import { displayPageName } from './lib/presentation';
import { VaultService } from './vault.service';
@Component({
  selector: 'app-page-appearance',
  imports: [IconComponent],
  template: `
    <section class="page-appearance" [class.has-cover]="!!cover()" (keydown.escape)="editing.set(false)">
      @if (cover()) {
        <div class="document-cover" [style.background]="paint()">
          @if (url(); as image) {
            <img [src]="image" alt="Page cover" />
          }
        </div>
      }
      <div class="appearance-actions">
        @if (icon()) {
          <button
            type="button"
            class="document-icon"
            aria-label="Change page icon"
            (click)="editing.set(!editing())"
            [disabled]="readonly() || !vault.writable()"
          >
            {{ icon() }}
          </button>
        }
        <button type="button" [class.hover-only]="!!icon() || !!cover()" (click)="editing.set(!editing())" [disabled]="readonly() || !vault.writable()">
          <app-icon name="image" />{{ cover() ? 'Change cover' : 'Add icon or cover' }}
        </button>
      </div>
      @if (!duplicateTitle()) {
        <p class="page-title">{{ pageTitle() }}</p>
      }
      @if (description()) {
        <p class="page-description">{{ description() }}</p>
      }
      @if (editing()) {
        <form class="appearance-panel" aria-label="Page appearance" (submit)="save($event)">
          <label
            >Page icon<input
              name="icon"
              aria-label="Page icon"
              [value]="icon()"
              maxlength="32"
              placeholder="Choose an emoji, e.g. 🚀"
          /></label>
          <div class="emoji-choices">
            @for (emoji of emojis; track emoji) {
              <button
                type="button"
                [attr.aria-label]="'Use icon ' + emoji"
                (click)="setIcon(emoji)"
              >
                {{ emoji }}
              </button>
            }
          </div>
          <label
            >Cover color or vault image<input
              name="cover"
              aria-label="Page cover"
              [value]="cover()"
              placeholder="#e7e5e4 or Assets/cover.jpg"
              list="page-cover-images"
          /></label>
          <label
            >Page description<textarea
              name="description"
              aria-label="Page description"
              rows="2"
              maxlength="500"
              [value]="description()"
              placeholder="One-line summary shown under the title"
          ></textarea></label>
          <datalist id="page-cover-images">
            @for (path of images(); track path) {
              <option [value]="path"></option>
            }
          </datalist>
          @if (error()) {
            <p role="alert">{{ error() }}</p>
          }
          <div>
            <button type="submit" class="primary" [disabled]="saving()">Save appearance</button
            ><button type="button" (click)="editing.set(false)">Cancel</button>
          </div>
        </form>
      }
    </section>
  `,
})
export class PageAppearanceComponent {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  private readonly closeReadEditor = effect(() => { if (this.readonly()) this.editing.set(false); });
  protected readonly vault = inject(VaultService);
  protected readonly editing = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly emojis = ['📄', '🚀', '🌿', '📚', '💡', '🎯', '🗓️', '✍️', '🧭', '✨'];
  private readonly meta = computed(() => parseFrontmatter(this.vault.text(this.path())).data);
  protected readonly pageTitle = computed(() => displayPageName(basename(this.path())));
  /**
   * G-01: a page has exactly one title. Demo/imported pages carry their
   * title as the body's first H1 (e.g. "# Welcome"); rendering the
   * filename title above it duplicated the heading. When the body H1
   * already is the displayed title, the body heading is the single
   * title and this zone renders only icon/cover affordances.
   */
  protected readonly duplicateTitle = computed(() => {
    const body = splitFrontmatter(this.vault.text(this.path())).body;
    const heading = /^\s*#\s+(.+?)\s*#*\s*$/m.exec(body)?.[1]?.trim();
    return Boolean(heading) && heading === this.pageTitle();
  });
  protected readonly icon = computed(() => String(this.meta()['icon'] ?? ''));
  protected readonly cover = computed(() => String(this.meta()['cover'] ?? ''));
  protected readonly description = computed(() => String(this.meta()['description'] ?? ''));
  protected readonly images = computed(() => this.vault.filePaths().filter(isImagePath));
  protected readonly paint = computed(() =>
    /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(this.cover()) ? this.cover() : 'var(--hover)',
  );
  protected readonly url = computed(() => this.vault.urls()[this.cover()] ?? '');
  constructor() {
    effect(() => {
      const cover = this.cover();
      if (this.images().includes(cover)) void this.vault.ensureUrl(cover);
    });
  }
  protected async setIcon(icon: string): Promise<void> {
    await this.write(icon, this.cover(), this.description());
  }
  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    await this.write(
      String(data.get('icon') ?? ''),
      String(data.get('cover') ?? '').trim(),
      String(data.get('description') ?? '').trim(),
    );
  }
  private async write(icon: string, cover: string, description: string): Promise<void> {
    if (this.saving() || this.readonly() || !this.vault.writable()) return;
    if (cover && !/^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(cover) && !this.images().includes(cover)) {
      this.error.set('Choose a color or an image in this vault.');
      return;
    }
    const path = this.path(),
      name = this.vault.name();
    this.saving.set(true);
    this.error.set('');
    try {
      await this.vault.flushEditors(path);
      if (this.vault.conflict() || this.vault.saveState() === 'error')
        throw Error('Save or resolve this page before changing its appearance.');
      if (this.path() !== path || this.vault.name() !== name) return;
      const body = patchFrontmatterProperty(
        patchFrontmatterProperty(
          patchFrontmatterProperty(this.vault.text(path), 'icon', icon || undefined),
          'cover',
          cover || undefined,
        ),
        'description',
        description || undefined,
      );
      await this.vault.writeText(path, body, 'appearance');
      if (this.vault.text(path) !== body) throw Error('Could not save the page appearance.');
      this.editing.set(false);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.saving.set(false);
    }
  }
}
