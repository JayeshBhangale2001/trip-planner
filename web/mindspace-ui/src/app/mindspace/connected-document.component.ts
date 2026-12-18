import { mountComponentFile } from './component-mount';
import { isComponentDefinitionPath, isComponentInstancePath } from './lib/component-library';
import {exportFile} from './lib/file-export';
import { CalculationClockService } from './calculation-clock.service';
import { resolveVaultLink } from './lib/note-navigation';
import {
  AfterViewInit,
  ApplicationRef,
  Component,
  DestroyRef,
  ElementRef,
  EnvironmentInjector,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { VaultService } from './vault.service';
import { mountDatabase } from './database-mount';
import {
  applyDocumentOperations,
  documentDataContext,
  parseDocument,
  runDocumentAction,
  serializeDocument,
  type ConnectedDocument,
  type DocumentOperation,
} from './lib/connected-document';
import { isDatabasePath, parseDatabase, type Database } from './lib/database';
import { formatFormula, type FormulaValue } from './lib/formula';
import {
  affectedConsumers,
  dependencyInputStamp,
  inspectDocumentDependencies,
  type DependencyReport,
} from './lib/formula-diagnostics';
import type { DocumentSurfaceProps } from './connected-document.react';
@Component({
  selector: 'app-connected-document',
  template: `@if (error()) {
      <aside class="document-error">
        <p role="alert">{{ error() }}</p>
        <button type="button" (click)="retrySave()">Retry save</button
        ><button type="button" (click)="downloadDraft()">Download draft JSON</button
        ><button type="button" (click)="reloadSaved()">
          {{ discardConfirmed() ? 'Confirm discard draft and reload' : 'Reload saved version' }}
        </button>
      </aside>
    }
    <div #surface></div>`,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .document-error {
      padding: 12px;
      color: var(--danger);
      background: var(--stage);
      white-space: pre-wrap;
    }
  `,
})
export class ConnectedDocumentComponent implements AfterViewInit {
  readonly path = input.required<string>();
  readonly readonly = input(false);
  readonly openLink = output<{ target: string }>();
  private readonly vault = inject(VaultService);
  private readonly clock = inject(CalculationClockService);
  private readonly app = inject(ApplicationRef);
  private readonly injector = inject(EnvironmentInjector);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  protected readonly error = signal('');
  protected readonly discardConfirmed = signal(false);
  private readonly document = signal<ConnectedDocument | null>(null);
  private readonly status = signal('Loading…');
  private readonly busy = signal(false);
  private root?: import('react-dom/client').Root;
  private renderSurface?: typeof import('./connected-document.react').DocumentSurface;
  private react?: typeof import('react');
  private loadedPath = '';
  private loadedVault = '';
  private baseSource = '';
  private dirty = false;
  private timer?: ReturnType<typeof setTimeout>;
  private saving?: Promise<void>;
  private unregister?: () => void;
  private generation = 0;
  private history: ConnectedDocument[] = [];
  private future: ConnectedDocument[] = [];
  private pendingAction?: { signature: string; key: string };
  private readonly mount = (
    host: HTMLElement,
    path: string,
    readonly: boolean,
    options?: { expression: string; values: Record<string, FormulaValue>; viewId?: string },
  ) =>
    mountDatabase(
      host,
      path,
      this.injector,
      this.app,
      (l) => this.openLink.emit({ target: l.target }),
      options?.viewId,
      readonly,
      options,
    );
  private readonly mountComponent=(host:HTMLElement,path:string)=>mountComponentFile(host,path,this.injector,this.app,link=>this.openLink.emit(link),this.loadedPath);
  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.generation++;
      clearTimeout(this.timer);
      this.unregister?.();
      void this.flush().catch(() => {});
      this.root?.unmount();
    });
    effect(() => {
      const path = this.path(),
        name = this.vault.name();
      untracked(() => {
        if (this.root && (path !== this.loadedPath || name !== this.loadedVault)) void this.load();
      });
    });
    effect(() => {
      this.document();
      this.clock.minute();
      this.readonly();
      this.vault.texts();
      this.vault.urls();
      this.vault.writable();
      this.status();
      this.busy();
      untracked(() => this.render());
    });
    effect(() => {
      const source = this.vault.text(this.path());
      untracked(() => {
        if (
          source &&
          this.root &&
          this.loadedPath === this.path() &&
          source !== this.baseSource &&
          !this.dirty &&
          !this.busy()
        ) {
          try {
            this.document.set(parseDocument(source));
            this.baseSource = source;
            this.history = [];
            this.future = [];
          } catch (e) {
            this.error.set((e as Error).message);
          }
        }
      });
    });
  }
  async ngAfterViewInit() {
    try {
      const [react, client, surface] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('./connected-document.react'),
      ]);
      this.react = (react as unknown as { default?: typeof react }).default ?? react;
      const dom = (client as unknown as { default?: typeof client }).default ?? client;
      this.renderSurface = surface.DocumentSurface;
      this.root = dom.createRoot(this.host().nativeElement);
      await this.load();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  private async load() {
    const gen = ++this.generation;
    clearTimeout(this.timer);
    if (this.dirty) {
      try {
        await this.flush();
      } catch (e) {
        this.error.set('Retained draft for ' + this.loadedPath + ': ' + (e as Error).message);
        return;
      }
    }
    if (this.dirty) {
      this.error.set('Save or resolve the document draft before navigating.');
      return;
    }
    const path = this.path(),
      vault = this.vault.name();
    this.loadedPath = path;
    this.loadedVault = vault;
    this.unregister?.();
    this.unregister = this.vault.registerEditor(
      'document:' + crypto.randomUUID(),
      () => this.loadedPath,
      () => this.flush(),
    );
    this.error.set('');
    this.status.set('Loading…');
    try {
      const source = await this.vault.ensureText(path);
      if (gen !== this.generation) return;
      this.baseSource = source;
      const editing = this.vault.editingText(path);
      this.dirty = this.vault.dirty(path) && editing !== source;
      this.document.set(parseDocument(this.dirty ? editing : source));
      if (this.dirty)
        this.error.set('Recovered an unsaved document draft. Retry save or download the draft.');
      this.history = [];
      this.future = [];
      await this.loadBindings();
      this.status.set(this.dirty ? 'Unsaved changes' : 'Saved');
    } catch (e) {
      this.document.set(null);
      this.error.set('Could not open this document: ' + (e as Error).message);
    }
  }
  private async loadBindings() {
    const d = this.document();
    if (!d) return;
    await Promise.all(
      Object.values(d.bindings).map(async (path) => {
        try {
          await this.vault.ensureText(path);
        } catch {}
      }),
    );
    const urls = d.blocks.flatMap(function collect(b): string[] {
      return [...(b.url ? [b.url] : []), ...(b.children ?? []).flatMap(collect)];
    });
    for (const path of Object.values(d.bindings)) {
      try {
        const db = parseDatabase(this.vault.text(path));
        for (const property of db.properties.filter(
          (p) => p.type === 'files' || /photo|image|cover/i.test(p.name),
        ))
          for (const row of db.rows) {
            const value = row.values[property.id];
            for (const url of Array.isArray(value) ? value : [value])
              if (typeof url === 'string') urls.push(url);
          }
      } catch {}
    }
    for (const component of d.components) {
      for (const match of component.source.matchAll(/src=["']([^"']+)["']/g)) urls.push(match[1]!);
    }
    await Promise.all(
      urls
        .filter((u) => !/^https?:\/\//i.test(u) && this.vault.filePaths().includes(u))
        .map(async (path) => {
          try {
            await this.vault.ensureUrl(path);
          } catch {}
        }),
    );
  }
  protected retrySave(): void {
    void this.flush().catch(() => {});
  }
  protected downloadDraft(): void {
    const data = this.document(),
      source = data ? serializeDocument(data) : this.vault.editingText(this.loadedPath);
    void exportFile(new Blob([source],{type:'application/json'}),this.loadedPath.split('/').at(-1)??'document-draft.json').catch(e=>this.error.set((e as Error).message));
  }
  protected async reloadSaved(): Promise<void> {
    if (this.dirty && !this.discardConfirmed()) {
      this.discardConfirmed.set(true);
      return;
    }
    this.dirty = false;
    this.discardConfirmed.set(false);
    this.vault.discardDraft(this.loadedPath);
    await this.load();
  }
  private edit = (next: ConnectedDocument, history = true) => {
    if (!this.vault.writable() || this.busy()) return;
    try {
      if (this.document() && serializeDocument(next) === serializeDocument(this.document()!))
        return;
      const checked = parseDocument(
        serializeDocument({ ...next, receipts: this.document()?.receipts ?? next.receipts }),
      );
      if (history && this.document()) {
        this.history.push(this.document()!);
        this.history = this.history.slice(-50);
        this.future = [];
      }
      this.document.set(checked);
      this.dirty = true;
      this.vault.touchDirty(this.loadedPath);
      this.status.set('Unsaved changes');
      this.error.set('');
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.flush().catch(() => {}), 450);
      void this.loadBindings();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  };
  private operate = (operations: DocumentOperation[]) => {
    const d = this.document();
    if (!d || (this.readonly() && operations.some((op) => op.kind !== 'set-property'))) return;
    try {
      this.edit(applyDocumentOperations(d, operations));
    } catch (e) {
      this.error.set((e as Error).message);
    }
  };
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.saving) {
      await this.saving;
      if (this.dirty) return this.flush();
      return;
    }
    const d = this.document();
    if (!this.dirty || !d || !this.vault.writable()) return;
    if (this.loadedVault !== this.vault.name())
      throw Error('The workspace changed. The old draft cannot be written into this workspace.');
    const source = serializeDocument(d),
      path = this.loadedPath,
      vault = this.loadedVault;
    if (this.vault.text(path) !== this.baseSource) {
      this.error.set(
        'The document changed elsewhere. Your draft is retained; resolve the vault conflict before saving.',
      );
      throw Error(this.error());
    }
    this.status.set('Saving…');
    this.saving = (async () => {
      await this.vault.writeText(path, source, 'connected-document');
      if (path !== this.loadedPath || vault !== this.loadedVault) return;
      if (this.vault.text(path) !== source) {
        this.error.set('Could not save this document. Your draft is retained.');
        this.status.set('Unsaved changes');
        throw Error(this.error());
      }
      this.baseSource = source;
      this.dirty = serializeDocument(this.document()!) !== source;
      this.status.set(this.dirty ? 'Unsaved changes' : 'Saved');
      if (!this.dirty) this.error.set('');
    })();
    try {
      await this.saving;
    } finally {
      this.saving = undefined;
    }
  }
  private run = async (
    actionId: string,
    input: Record<string, FormulaValue>,
    confirmed = false,
    formId?: string,
  ): Promise<void> => {
    if (this.busy() || !this.vault.writable())
      throw Error('This vault is not writable or an action is running.');
    await this.flush();
    const d = this.document();
    if (!d) throw Error('Document is unavailable.');
    const action = d.actions.find((a) => a.id === actionId);
    if (!action) throw Error('Action not found.');
    if (action.operations.some((op) => op.kind.startsWith('trash-')) && !confirmed)
      throw Error('Use a native button to confirm moving items to trash.');
    const path = action.target ?? this.loadedPath;
    if (action.target && !Object.values(d.bindings).includes(action.target))
      throw Error('Action target is not bound.');
    this.busy.set(true);
    try {
      const source = await this.vault.ensureText(path),
        signature = actionId + JSON.stringify(input);
      if (this.pendingAction?.signature !== signature)
        this.pendingAction = { signature, key: crypto.randomUUID() };
      const next = runDocumentAction(
        d,
        actionId,
        source,
        input,
        this.pendingAction.key,
        new Date().toISOString(),
        Object.fromEntries(
          Object.values(d.bindings).map((p) => [p, parseDatabase(this.vault.text(p))]),
        ),
        formId,
      );
      await this.vault.writeText(path, next, 'document-action');
      if (this.vault.text(path) !== next)
        throw Error('Action could not be saved. Retry to resume safely.');
      this.pendingAction = undefined;
      if (path === this.loadedPath) {
        this.history.push(d);
        this.future = [];
        this.baseSource = next;
        this.document.set(parseDocument(next));
      }
      this.status.set('Action completed');
      this.error.set('');
    } finally {
      this.busy.set(false);
    }
  };
  private formulaCache = new Map<string, { text: string; identity: string }>();
  private inputStamps = new Map<string, string>();
  private databaseSources = new Map<string, string>();
  private seenClock = '';
  private formulasReady = false;
  private formulaResults(
    d: ConnectedDocument,
    databases: Record<string, Database>,
  ): Record<string, { text: string; identity: string }> {
    const minute = this.clock.minute();
    const clock = minute !== this.seenClock;
    const paths: string[] = [];
    const bound = new Set(Object.values(d.bindings));
    for (const path of bound) {
      const source = this.vault.text(path);
      if (this.databaseSources.get(path) !== source) paths.push(path);
      this.databaseSources.set(path, source);
    }
    for (const path of [...this.databaseSources.keys()])
      if (!bound.has(path)) this.databaseSources.delete(path);
    let report: DependencyReport;
    try {
      report = inspectDocumentDependencies(d, databases);
    } catch {
      return Object.fromEntries(this.formulaCache);
    }
    const ids: string[] = [];
    const live = new Set(report.nodes.map((node) => node.id));
    for (const node of report.nodes) {
      const stamp = dependencyInputStamp(node);
      if (this.inputStamps.get(node.id) !== stamp) ids.push(node.id);
      this.inputStamps.set(node.id, stamp);
    }
    for (const id of [...this.inputStamps.keys()]) if (!live.has(id)) this.inputStamps.delete(id);
    const affected = new Set(
      this.formulasReady
        ? affectedConsumers(report, { paths, ids, clock })
        : report.subscriptions.map((sub) => sub.consumer),
    );
    this.formulasReady = true;
    this.seenClock = minute;
    for (const node of report.nodes) {
      if (node.expression === undefined || !affected.has(node.id)) continue;
      const identity =
        report.subscriptions.find((sub) => sub.consumer === node.id)?.identity ?? node.id;
      const text = node.valueError
        ? '⚠ ' + node.valueError
        : formatFormula(node.value ?? null);
      this.formulaCache.set(node.id, { text, identity });
    }
    for (const id of [...this.formulaCache.keys()]) if (!live.has(id)) this.formulaCache.delete(id);
    return Object.fromEntries(this.formulaCache);
  }
  private open = (target: string): void => {
    const link = resolveVaultLink(target, {
      files: this.vault.filePaths(),
      sourcePath: this.loadedPath,
      vaultName: this.vault.name(),
      origin: location.origin,
    });
    if (!link) {
      if (/^(https?:|mailto:|tel:)/i.test(target))
        window.open(target, '_blank', 'noopener,noreferrer');
      else this.error.set('Invalid page link.');
      return;
    }
    if (link.invalid) {
      this.error.set('Invalid page link.');
      return;
    }
    this.openLink.emit({ target: link.path ?? target });
  };
  private render() {
    if (!this.root || !this.react || !this.renderSurface) return;
    const d = this.document();
    if (!d) return;
    const databases: Record<string, Database> = {};
    for (const path of Object.values(d.bindings)) {
      try {
        databases[path] = parseDatabase(this.vault.text(path));
      } catch {}
    }
    const componentFiles: Record<string, string> = {};
    const referencedInstances = new Set<string>();
    const collectInstances = (blocks: ConnectedDocument['blocks']): void => {
      for (const block of blocks) {
        if (block.instancePath) referencedInstances.add(block.instancePath);
        if (block.children) collectInstances(block.children);
      }
    };
    collectInstances(d.blocks);
    if (referencedInstances.size) {
      for (const path of this.vault.filePaths()) {
        if (isComponentDefinitionPath(path) || referencedInstances.has(path))
          componentFiles[path] = this.vault.text(path);
      }
    }
    const props: DocumentSurfaceProps = {
      hostPath:this.loadedPath,
      availableComponentInstances:this.vault.filePaths().filter(isComponentInstancePath),
      componentFiles,
      mountComponent:this.mountComponent,
      document: d,
      readonly: this.readonly(),
      writable: this.vault.writable(),
      busy: this.busy(),
      status: this.status(),
      context: documentDataContext(d, databases),
      availableDatabases: this.vault.filePaths().filter(isDatabasePath),
      databases,
      assetUrls: this.vault.urls(),
      edit: (d) => {
        if (!this.readonly()) this.edit(d);
      },
      operate: this.operate,
      run: this.run,
      mountDatabase: this.mount,
      open: this.open,
      canUndo: !!this.history.length,
      canRedo: !!this.future.length,
      formulaResults: this.formulaResults(d, databases),
      undo: () => {
        if (this.readonly() || this.busy() || !this.history.length) return;
        this.future.push(d);
        const prev = this.history.pop()!;
        this.edit(prev, false);
      },
      redo: () => {
        if (this.readonly() || this.busy() || !this.future.length) return;
        this.history.push(d);
        this.edit(this.future.pop()!, false);
      },
    };
    this.root.render(this.react.createElement(this.renderSurface, props));
  }
}
