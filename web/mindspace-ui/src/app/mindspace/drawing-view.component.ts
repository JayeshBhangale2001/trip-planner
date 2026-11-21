import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { VaultService } from './vault.service';
/** React is imported only when a drawing is opened. No collaboration transport is enabled. */
@Component({
  selector: 'app-drawing-view',
  template: `<div class="drawing-actions">
      <button [disabled]="readonly() || !vault.writable()" (click)="importMermaid()">Import Mermaid</button
      ><span role="status">{{ status() }}</span
      ><button type="button" [disabled]="readonly() || !vault.writable()" (click)="retry()">Save drawing</button
      ><button type="button" (click)="fit()">Fit drawing</button>
    </div>
    <div #drawing class="drawing-host"></div>`,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 400px;
    }
    .drawing-host {
      flex: 1;
      min-height: 350px;
      height: calc(100% - 60px);
      width: 100%;
      touch-action: none;
    }
    .drawing-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      padding: 8px;
    }
    button {
      min-height: 44px;
    }
  `,
})
export class DrawingViewComponent implements AfterViewInit {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  protected readonly vault = inject(VaultService);
  protected readonly status = signal('Loading drawing…');
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('drawing');
  private root?: import('react-dom/client').Root;
  private api: any;
  private timer?: ReturnType<typeof setTimeout>;
  private pending: string | null = null;
  private pendingPath = '';
  private lastScene = '';
  private saving: Promise<void> | null = null;
  private generation = 0;
  private unregister?: () => void;
  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.generation++;
      clearTimeout(this.timer);
      this.unregister?.();
      this.root?.unmount();
    });
    effect(() => {
      const p = this.path();
      this.readonly();
      untracked(() => {
        if (this.root) void this.load(p);
      });
    });
  }
  ngAfterViewInit() {
    void this.load(this.path());
  }
  private async load(path: string) {
    const generation = ++this.generation;
    this.status.set('Loading drawing…');
    try {
      await this.flush();
      const text = await this.vault.ensureText(path);
      const data = JSON.parse(text);
      if (data.type !== 'excalidraw' || !Array.isArray(data.elements))
        throw Error('Invalid Excalidraw document.');
      (window as any).EXCALIDRAW_ASSET_PATH = new URL('assets/excalidraw/', document.baseURI).href;
      const [reactModule, domModule, editor] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('@excalidraw/excalidraw'),
      ]);
      // Optimized builds expose these CommonJS packages through their default export;
      // the dev server also supports named namespace exports. Normalize both forms.
      const React =
        (reactModule as unknown as { default?: typeof reactModule }).default ?? reactModule;
      const dom = (domModule as unknown as { default?: typeof domModule }).default ?? domModule;
      if (generation !== this.generation) return;
      this.root?.unmount();
      this.root = dom.createRoot(this.host().nativeElement);
      this.unregister?.();
      this.unregister = this.vault.registerEditor(
        'drawing-' + path,
        () => path,
        () => this.flush(),
      );
      let initial = true;
      let fitAfterLoad = data.elements.length > 0;
      this.lastScene = '';
      this.pending = null;
      this.root.render(
        React.createElement(editor.Excalidraw, {
          initialData: data,
          viewModeEnabled: this.readonly() || !this.vault.writable(),
          excalidrawAPI: (api: any) => (this.api = api),
          onChange: (elements: any, appState: any, files: any) => {
            if (fitAfterLoad && elements.length) {
              fitAfterLoad = false;
              requestAnimationFrame(() => this.fit());
            }
            if (this.readonly() || !this.vault.writable() || generation !== this.generation) return;
            const serialized = JSON.stringify({
              type: 'excalidraw',
              version: 2,
              source: 'Mindspace',
              elements,
              appState: {
                viewBackgroundColor: appState.viewBackgroundColor,
                gridSize: appState.gridSize,
              },
              files,
              mindspace: data.mindspace,
            });
            if (initial) {
              initial = false;
              this.lastScene = serialized;
              return;
            }
            if (serialized === this.lastScene || serialized === this.pending) return;
            this.pending = serialized;
            this.pendingPath = path;
            this.vault.touchDirty(path);
            clearTimeout(this.timer);
            this.timer = setTimeout(() => void this.flush(), 600);
          },
        }),
      );
      this.status.set('');
    } catch (e) {
      this.status.set((e as Error).message);
    }
  }
  protected fit() {
    this.api?.scrollToContent(this.api.getSceneElements(), {
      fitToViewport: true,
      viewportZoomFactor: 0.85,
    });
  }
  protected retry() {
    void this.flush();
  }
  private async flush() {
    clearTimeout(this.timer);
    if (this.saving) await this.saving;
    if (this.pending === null) return;
    const text = this.pending,
      path = this.pendingPath;
    this.saving = this.vault.writeText(path, text, 'drawing');
    await this.saving;
    this.saving = null;
    if (this.vault.text(path) !== text) {
      this.status.set('Drawing draft retained. Resolve the vault conflict or retry Save drawing.');
      return;
    }
    this.lastScene = text;
    if (this.pending === text) this.pending = null;
    this.status.set('Saved');
  }
  protected async importMermaid() {
    if (this.readonly() || !this.vault.writable()) return;
    const source = window.prompt('Paste Mermaid source. This adds editable shapes to the drawing.');
    if (!source || !this.api) return;
    try {
      const [{ parseMermaidToExcalidraw }, { convertToExcalidrawElements }] = await Promise.all([
        import('@excalidraw/mermaid-to-excalidraw'),
        import('@excalidraw/excalidraw'),
      ]);
      const result = await parseMermaidToExcalidraw(source, { elbow: true });
      this.api.updateScene({
        elements: [...this.api.getSceneElements(), ...convertToExcalidrawElements(result.elements)],
      });
      if (result.files) this.api.addFiles(Object.values(result.files));
      this.status.set('Diagram imported.');
    } catch (e) {
      this.status.set((e as Error).message);
    }
  }
}
