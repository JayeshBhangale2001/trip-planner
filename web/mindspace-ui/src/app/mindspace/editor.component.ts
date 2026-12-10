import { Component, computed, effect, input, output, signal, viewChild } from '@angular/core';
import { SourceEditorComponent } from './source-editor.component';
import { VisualPageComponent } from './visual-page.component';

@Component({
  selector: 'app-editor',
  imports: [SourceEditorComponent, VisualPageComponent],
  template: `
    @if (showModeBar()) { <div class="page-mode-bar" role="group" aria-label="Editor mode">
      <button type="button" [class.active]="!source()" (click)="switchMode(false)">Visual</button>
      <button type="button" [class.active]="source()" (click)="switchMode(true)">Source</button>
    </div> }
    @if (source()) {
      <app-source-editor [path]="path()" mode="source" (openLink)="openLink.emit($event)" />
    } @else {
      <app-visual-page [path]="path()" [heading]="heading()" (openLink)="openLink.emit($event)" />
    }
  `,
  styles: `
    :host {
      display: block;
      min-height: 100%;
    }
    .page-mode-bar {
      display: flex;
      gap: 0.3rem;
      margin: 0 0 0.4rem;
    }
    .page-mode-bar button {
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: var(--muted);
      padding: 0.4rem 0.7rem;
      min-height: 36px;
    }
    .page-mode-bar button.active {
      color: var(--ink);
      background: var(--accent-soft);
    }
    :host-context(.mobile-shell) {
      .page-mode-bar button {
        min-height: 48px;
      }
    }
  `,
})
export class EditorComponent {
  readonly path = input.required<string>();
  readonly heading = input<string | undefined>(undefined);
  readonly mode = input<'live' | 'source'>('live');
  readonly showModeBar = input(true);
  readonly mobileSlash = input(false);
  readonly openLink = output<{
    target: string;
    path?: string;
    heading?: string;
    newTab?: boolean;
  }>();
  readonly slash = output<{ query: string; from: number } | null>();
  private readonly override = signal<boolean | null>(null);
  protected readonly source = computed(() => this.override() ?? this.mode() === 'source');
  private readonly visual = viewChild(VisualPageComponent);
  private readonly raw = viewChild(SourceEditorComponent);
  constructor() {
    effect(() => {
      this.mode();
      this.override.set(null);
    });
  }
  async switchMode(source: boolean): Promise<void> {
    await this.flush();
    this.override.set(source);
  }
  flush(): Promise<void> {
    return this.visual()?.flush() ?? this.raw()?.flush() ?? Promise.resolve();
  }
  closeTransient(): boolean {
    return this.visual()?.closeTransient() ?? false;
  }
  focus(): void {
    this.source() ? this.raw()?.focus() : this.visual()?.focus();
  }
  format(kind: 'bold' | 'italic' | 'link' | 'h2' | 'list' | 'task' | 'quote' | 'code'): void {
    if (this.source()) this.raw()?.format(kind);
    else
      this.visual()?.executeId(
        ({ list: 'bullet', link: 'page' } as Record<string, string>)[kind] ?? kind,
      );
  }
  undo(): void {
    if (!this.source()) this.visual()?.executeId('undo');
  }
  openSlash(): void {
    if (!this.source()) this.visual()?.showInsert();
  }
  applySlash(insert: string, from: number): void {
    this.source() ? this.raw()?.applySlash(insert, from) : this.visual()?.insertMarkdown(insert);
  }
}
