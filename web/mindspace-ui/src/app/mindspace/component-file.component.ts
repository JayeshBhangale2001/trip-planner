import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { VaultService } from './vault.service';
import { VaultApi } from './vault-api';
import { AuthService } from './auth.service';
import { CalculationClockService } from './calculation-clock.service';
import { ComponentLibraryService } from './component-library.service';
import {
  parseComponentFile,
  type ComponentInstance,
  type LibraryComponent,
} from './lib/component-library';
import {
  documentDataContext,
  evaluateDocument,
  parseDocument,
  runDocumentAction,
} from './lib/connected-document';
import { parseDatabase, type Database } from './lib/database';
import { parseComponentTemplate, type TemplateNode } from './lib/component-template';
import type { FormulaValue } from './lib/formula';
import type { ComponentSurfaceProps } from './component-file.react';

@Component({
  selector: 'app-component-file',
  template: '@if(startupError()){<p role="alert">{{startupError()}}</p>}<div #surface></div>',
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    :host ::ng-deep .component-platform {
      display: grid;
      gap: 16px;
      padding: 12px;
      min-width: 0;
      color: var(--ink, inherit);
    }
    :host ::ng-deep .component-platform header h2 {
      margin: 0;
      font-size: 22px;
    }
    :host ::ng-deep .component-platform form {
      display: grid;
      gap: 12px;
      max-width: 780px;
    }
    :host ::ng-deep .component-platform label {
      display: grid;
      gap: 5px;
      min-width: 0;
    }
    :host ::ng-deep .component-platform input,
    :host ::ng-deep .component-platform select,
    :host ::ng-deep .component-platform textarea,
    :host ::ng-deep .component-platform button {
      font: inherit;
      color: inherit;
      background: var(--stage, #fff);
      border: 1px solid var(--border, #aaa);
      border-radius: 6px;
      min-height: 40px;
      padding: 8px;
      box-sizing: border-box;
      max-width: 100%;
    }
    :host ::ng-deep .component-platform input:not([type='checkbox']),
    :host ::ng-deep .component-platform select,
    :host ::ng-deep .component-platform textarea {
      width: 100%;
      min-width: 0;
    }
    :host ::ng-deep .component-platform textarea {
      font:
        13px ui-monospace,
        monospace;
      resize: vertical;
    }
    :host ::ng-deep .component-platform p,
    :host ::ng-deep .component-platform code {
      overflow-wrap: anywhere;
      margin: 5px 0;
    }
    :host ::ng-deep .component-platform [role='alert'] {
      color: var(--danger, #b42318);
    }
    :host ::ng-deep .component-platform button:disabled {
      opacity: 0.5;
    }
    :host ::ng-deep .component-platform fieldset {
      border: 1px solid var(--border, #aaa);
      border-radius: 8px;
      min-width: 0;
      display: grid;
      gap: 8px;
    }
    :host ::ng-deep .component-editor-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    :host ::ng-deep .component-preview {
      min-width: 0;
    }
    :host ::ng-deep .component-runtime-note {
      font-size: 12px;
      opacity: 0.75;
    }
  `,
})
export class ComponentFileComponent implements AfterViewInit {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  readonly embedded = input(false);
  readonly defaultContext = input('');
  readonly openLink = output<{ target: string }>();
  private readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  private readonly library = inject(ComponentLibraryService);
  private readonly clock = inject(CalculationClockService);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly busy = signal(false);
  private readonly error = signal('');
  private readonly status = signal('');
  private readonly previewContext = signal<string | undefined>(undefined);
  private react?: typeof import('react');
  private root?: import('react-dom/client').Root;
  private surface?: typeof import('./component-file.react').ComponentFileSurface;
  protected readonly startupError = signal('');
  private alive = true;
  private dirty = false;
  private loadedKey = '';
  private pending?: { signature: string; key: string };
  constructor() {
    const unregister = this.vault.registerEditor(
      'component-' + crypto.randomUUID(),
      () => this.path(),
      async () => {
        if (this.dirty)
          throw Error(
            'Publish, save or discard the component draft before leaving. Download draft keeps a recovery copy.',
          );
      },
    );
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (this.dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    inject(DestroyRef).onDestroy(() => {
      this.alive = false;
      unregister();
      window.removeEventListener('beforeunload', beforeUnload);
      this.root?.unmount();
    });
    effect(() => {
      this.path();
      this.readonly();
      this.embedded();
      this.defaultContext();
      this.vault.texts();
      this.vault.filePaths();
      this.vault.urls();
      this.vault.writable();
      this.vault.contextId();
      this.auth.contextId();
      this.clock.minute();
      this.busy();
      this.status();
      this.error();
      this.previewContext();
      untracked(() => this.render());
    });
  }
  async ngAfterViewInit() {
    try {
      const [react, client, surface] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('./component-file.react'),
      ]);
      if (!this.alive) return;
      this.react = (react as unknown as { default?: typeof react }).default ?? react;
      const dom = (client as unknown as { default?: typeof client }).default ?? client;
      this.surface = surface.ComponentFileSurface;
      this.root = dom.createRoot(this.host().nativeElement);
      this.render();
    } catch (e) {
      if (this.alive)
        this.startupError.set('Could not load the component renderer. ' + (e as Error).message);
    }
  }
  private render() {
    if (!this.react || !this.root || !this.surface) return;
    const path = this.path(),
      key = this.library.draftKey(path),
      scope = this.vault.contextId(),
      account = this.auth.contextId();
    if (key !== this.loadedKey) {
      this.loadedKey = key;
      this.dirty = !this.embedded() && !!this.library.drafts.get(key);
      this.pending = undefined;
      this.busy.set(false);
      this.previewContext.set(undefined);
      this.error.set('');
      this.status.set('');
    }
    const current = () =>
      this.alive &&
      scope === this.vault.contextId() &&
      account === this.auth.contextId() &&
      path === this.path();
    let file: LibraryComponent | ComponentInstance | null = null,
      context: Record<string, FormulaValue> = {},
      actions: { id: string; label: string }[] = [],
      contextPath = '',
      contextError = '';
    let registry: ComponentSurfaceProps['registry'] = {};
    try {
      registry = this.library.registry().definitions;
      file = parseComponentFile(this.vault.text(path));
      contextPath =
        this.previewContext() ??
        (file.kind === 'mindspace-component-instance'
          ? (file.context ?? this.defaultContext())
          : '');
      if (contextPath) {
        const d = parseDocument(this.vault.text(contextPath)),
          databases: Record<string, Database> = {};
        for (const p of Object.values(d.bindings)) databases[p] = parseDatabase(this.vault.text(p));
        context = Object.fromEntries(
          evaluateDocument(d, documentDataContext(d, databases))
            .filter((v) => !v.error)
            .map((v) => [v.name, v.value ?? null]),
        );
        actions = d.actions;
      }
      const definition =
        file.kind === 'mindspace-component' ? file : registry[file.definition]?.definition;
      if (definition) {
        const nodes = parseComponentTemplate(definition.source);
        const visit = (nodes: TemplateNode[]) => {
          for (const n of nodes) {
            const src = n.tag === 'Image' ? n.attrs?.['src'] : undefined;
            if (src && this.vault.filePaths().includes(src) && !this.vault.urls()[src])
              void this.vault.ensureUrl(src);
            visit(n.children ?? []);
          }
        };
        visit(nodes);
      }
    } catch (e) {
      contextError = (e as Error).message;
    }
    const p: ComponentSurfaceProps = {
      path,
      source: this.vault.text(path),
      revision: this.vault.revision(path),
      readonly: this.readonly() && !this.dirty,
      embedded: this.embedded(),
      writable: this.vault.writable(),
      registry,
      context,
      pages: this.vault.filePaths().filter((p) => p.endsWith('.mindpage.json')),
      assets: this.vault.urls(),
      actions,
      busy: this.busy(),
      status:
        this.status() ||
        (this.dirty && this.readonly()
          ? 'Unsaved component draft restored. Publish or discard it before returning to Read.'
          : ''),
      error: this.error() || contextError,
      initialDraft: this.embedded() ? undefined : this.library.drafts.get(key),
      draftChange: (draft) => {
        if (!current() || this.embedded()) return;
        if (draft) this.library.drafts.set(key, draft);
        else this.library.drafts.delete(key);
      },
      dirty: (dirty) => {
        if (!current() || this.embedded() || dirty === this.dirty) return;
        if (dirty && !this.dirty) this.vault.touchDirty(path);
        if (!dirty && this.dirty) this.vault.discardDraft(path);
        this.dirty = dirty;
        this.render();
      },
      contextPath: (path) => {
        if (current()) this.previewContext.set(path);
      },
      open: (target) => {
        if (current()) this.openLink.emit({ target });
      },
      createInstance: async (definition) => {
        if (!current()) throw Error('The open workspace changed.');
        const created = await this.library.createInstance(definition);
        if (current()) this.openLink.emit({ target: created });
      },
      save: async (next, revision) => {
        if (!current()) throw Error('The open workspace changed.');
        this.busy.set(true);
        this.error.set('');
        try {
          await this.library.save(path, next, revision);
          if (current()) {
            this.dirty = false;
            this.library.drafts.delete(key);
            this.previewContext.set(undefined);
            this.status.set(
              next.kind === 'mindspace-component'
                ? 'Published new component version'
                : 'Instance saved',
            );
          }
        } catch (e) {
          if (current()) this.error.set((e as Error).message);
          throw e;
        } finally {
          if (current()) this.busy.set(false);
        }
      },
      run: async (action, input) => {
        if (!current() || !contextPath || this.busy() || !this.vault.writable()) return;
        this.busy.set(true);
        this.error.set('');
        try {
          if (this.vault.dirty(contextPath))
            throw Error('Save or resolve the context page draft first.');
          const d = parseDocument(this.vault.text(contextPath)),
            a = d.actions.find((a) => a.id === action);
          if (!a) throw Error('Action not found in the chosen context page.');
          if (a.operations.some((op) => op.kind.startsWith('trash-')))
            throw Error('Open the context page to confirm moving content to trash.');
          const target = a.target ?? contextPath;
          if (a.target && !Object.values(d.bindings).includes(a.target))
            throw Error('Action target is not bound to this page.');
          if (this.vault.dirty(target))
            throw Error('Resolve the target draft before running this action.');
          const source = await this.vault.ensureText(target);
          if (!current()) return;
          const signature = JSON.stringify([contextPath, action, input]);
          if (this.pending?.signature !== signature)
            this.pending = { signature, key: crypto.randomUUID() };
          if (this.vault.kind() === 'server') {
            const vault = this.vault.name();
            const result = await this.api.content<{
              path: string;
              revision: number;
              replayed: boolean;
            }>('components/action', {
              path: contextPath,
              actionId: action,
              expectedRevision: this.vault.revision(contextPath),
              idempotencyKey: this.pending.key,
              inputsJson: JSON.stringify(input),
              targetExpectedRevision: this.vault.revision(target),
              vault,
            });
            const saved = await this.api.file(vault, result.path);
            if (!current()) return;
            if (
              !this.vault.dirty(result.path) &&
              this.vault.revision(result.path) <= saved.revision
            )
              this.vault.acceptCreatedText(
                result.path,
                new TextDecoder().decode(saved.bytes),
                saved.revision,
                scope,
              );
            this.pending = undefined;
            this.status.set(
              result.replayed ? 'Action recovered without repeating it' : 'Action completed',
            );
            return;
          }
          const databases: Record<string, Database> = {};
          for (const path of Object.values(d.bindings))
            databases[path] = parseDatabase(this.vault.text(path));
          const next = runDocumentAction(
            d,
            action,
            source,
            input,
            this.pending.key,
            new Date().toISOString(),
            databases,
          );
          await this.vault.writeText(target, next, 'component-action');
          if (!current()) return;
          if (this.vault.text(target) !== next)
            throw Error('Action could not be saved. Click again to retry the same action.');
          this.pending = undefined;
          this.status.set('Action completed');
        } catch (e) {
          if (current()) this.error.set((e as Error).message);
        } finally {
          if (current()) this.busy.set(false);
        }
      },
    };
    this.root.render(this.react.createElement(this.surface, { ...p, key }));
  }
}
