import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { basename } from './lib/paths';
import { VaultService } from './vault.service';

/** Read binary attachments through the vault driver, including authenticated servers. */
@Component({
  selector: 'app-image-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="image-preview" data-testid="image-preview" [attr.aria-busy]="state() === 'loading'">
      @if (state() === 'loading') {
        <p role="status">Loading image…</p>
      }
      @for (source of sources(); track source.id) {
        <img data-testid="attachment-image" [src]="source.url" [alt]="name()" [hidden]="state() !== 'ready'" (load)="loaded($event)" (error)="failed($event)" />
      }
      @if (state() === 'error') {
        <div role="alert">
          <p>Could not load {{ name() }}. The image may be unavailable or damaged.</p>
          <button type="button" (click)="retry()">Retry image</button>
        </div>
      }
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; width: 100%; }
    .image-preview { display: grid; justify-items: center; gap: 1rem; padding: 1rem; box-sizing: border-box; overflow: auto; }
    img { display: block; max-width: 100%; max-height: 75dvh; object-fit: contain; }
    img[hidden] { display: none; }
    p { overflow-wrap: anywhere; text-align: center; }
    button { min-height: 44px; padding: .5rem 1rem; }
  `
})
export class ImageViewComponent {
  readonly path = input.required<string>();
  private readonly vault = inject(VaultService);
  protected readonly sources = signal<{ id: number; url: string }[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly name = () => basename(this.path());
  private generation = 0;

  constructor() {
    effect(() => {
      const path = this.path();
      untracked(() => { void this.load(path); });
    });
  }

  protected retry(): void { void this.load(this.path()); }

  protected loaded(event: Event): void {
    if ((event.target as HTMLImageElement).src === this.sources()[0]?.url) this.state.set('ready');
  }

  protected failed(event: Event): void {
    if ((event.target as HTMLImageElement).src === this.sources()[0]?.url) this.state.set('error');
  }

  private async load(path: string): Promise<void> {
    const generation = ++this.generation;
    this.sources.set([]);
    this.state.set('loading');
    // ensureUrl returns null on a read failure; never send binary files to the editor.
    const url = await this.vault.ensureUrl(path);
    if (generation !== this.generation) return;
    if (url) this.sources.set([{ id: generation, url }]);
    if (!url) this.state.set('error');
  }
}
