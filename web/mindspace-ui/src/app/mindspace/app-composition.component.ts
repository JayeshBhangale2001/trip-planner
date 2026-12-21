import {
  Component,
  DestroyRef,
  ElementRef,
  effect,
  input,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { VaultService } from './vault.service';
import { AuthService } from './auth.service';
import { AppCompositionService } from './app-composition.service';
import { parseAppComposition } from './lib/app-composition';
import { STYLE_PATH, normalizeVaultStyles } from './lib/app-styles';
import { parsePreviewSnapshot } from './lib/app-preview';
import {
  APPS_PATH,
  addVaultApp,
  parseAppRegistry,
  resolveActiveApp,
  switchVaultApp,
  type VaultApp,
} from './lib/app-registry';
import { isNativeApp } from './lib/platform';
@Component({
  selector: 'app-composition',
  template: `<div #surface></div>
    @if (error()) {
      <section role="alert">
        <p>{{ error() }}</p>
        <label
          >Recover app source<textarea
            [value]="recovery()"
            [readOnly]="service.preparing() || commands.busy()"
            (input)="repair($event)"
          ></textarea></label
        ><button
          [disabled]="
            !vault.writable() || service.preparing() || commands.busy() || !!commands.pending()
          "
          (click)="publishRecovery()"
        >
          Validate and publish recovery</button
        ><button [disabled]="service.preparing() || commands.busy()" (click)="discardRecovery()">
          Discard recovery draft
        </button>
        @if (commands.pending()) {
          <button [disabled]="!vault.writable() || commands.busy()" (click)="retryRecovery()">
            Retry recovery publication
          </button>
        }
        <button (click)="openVault()">Open vault</button>
      </section>
    }`,
  styles: `
    :host {
      display: block;
      height: 100%;
      min-width: 0;
      overflow: auto;
    }
    section[role='alert'] {
      padding: 24px;
    }
    textarea {
      display: block;
      width: 100%;
      min-height: 300px;
      font-family: monospace;
    }
  `,
})
export class AppCompositionComponent {
  protected readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  protected readonly service = inject(AppCompositionService);
  protected readonly commands = this.service.commands;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly loaded = signal(false);
  protected readonly error = signal('');
  protected readonly recovery = signal('');
  private root?: import('react-dom/client').Root;
  private react?: typeof import('react');
  private view?: typeof import('./app-composition.react');
  private alive = true;
  /**
   * When set (app-page hosting, NOTION-UI N6), this host renders the
   * registered app at this `.app.json` path instead of the active app.
   */
  readonly appPath = input<string>('');
  private resolveTarget(): VaultApp {
    const wanted = this.appPath();
    if (!wanted) return resolveActiveApp(this.vault.text(APPS_PATH), this.vault.writable());
    const app =
      parseAppRegistry(this.vault.text(APPS_PATH)).apps.find((item) => item.path === wanted) ??
      ({ id: 'app', title: 'App', path: wanted, access: 'read' } as VaultApp);
    if (app.access === 'write' && !this.vault.writable())
      throw Error('This app is limited to people who can edit the vault.');
    return app;
  }
  private editorPath() {
    try {
      return this.resolveTarget().path;
    } catch {
      return this.appPath() || 'Mindspace.app.json';
    }
  }
  private readonly hostScheme = signal<'light' | 'dark'>(
    document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark',
  );
  private dirty = false;
  private recoveryEditing = false;
  private recoveryRevision = 0;
  private recoveryCompletion = 0;
  private back?: { remove: () => Promise<void> };
  constructor() {
    const unregister = this.vault.registerEditor(
      'composition-' + crypto.randomUUID(),
      () => this.editorPath(),
      async () => {
        if (this.dirty) throw Error('Publish or discard the app composition draft first.');
      },
    );
    const theme = new MutationObserver(() =>
      this.hostScheme.set(document.documentElement.dataset['theme'] === 'light' ? 'light' : 'dark'),
    );
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    inject(DestroyRef).onDestroy(() => {
      this.alive = false;
      theme.disconnect();
      this.root?.unmount();
      unregister();
      void this.back?.remove();
    });
    void this.bindBack();
    effect(() => {
      this.vault.contextId();
      this.auth.contextId();
      untracked(
        () => void this.commands.activate().catch((e) => this.commands.error.set(e.message)),
      );
    });
    effect(() => {
      this.host();
      untracked(() => void this.mount());
    });
    effect(() => {
      this.loaded();
      this.vault.texts();
      this.hostScheme();
      this.vault.files();
      this.vault.writable();
      this.query();
      this.appPath();
      this.commands.ready();
      this.service.preparing();
      this.commands.busy();
      this.commands.pending();
      this.commands.error();
      this.commands.status();
      this.commands.undoKey();
      this.commands.completion();
      this.vault.contextId();
      this.auth.contextId();
      untracked(() => this.render());
    });
  }
  private async bindBack() {
    try {
      if (!isNativeApp()) return;
      const { App } = await import('@capacitor/app');
      const h = await App.addListener('backButton', ({ canGoBack }) => {
        if (this.dirty) {
          this.commands.error.set('Publish or discard the app draft before leaving.');
          return;
        }
        if (canGoBack) window.history.back();
        else void App.exitApp();
      });
      if (this.alive) this.back = h;
      else await h.remove();
    } catch {
      /* Browser/non-native host. */
    }
  }
  private async mount() {
    try {
      const [react, client, view] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('./app-composition.react'),
      ]);
      if (!this.alive) return;
      this.react = (react as unknown as { default?: typeof react }).default ?? react;
      const dom = (client as unknown as { default?: typeof client }).default ?? client;
      this.view = view;
      this.root = dom.createRoot(this.host().nativeElement);
      this.loaded.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected openVault = () => {
    if (this.dirty) {
      this.commands.error.set('Publish or discard the app draft first.');
      return;
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { builder: '1', screen: null, design: null },
      queryParamsHandling: 'merge',
    });
  };
  protected repair(e: Event) {
    this.recovery.set((e.target as HTMLTextAreaElement).value);
    if (!this.recoveryEditing) this.recoveryCompletion = this.commands.completion();
    this.recoveryEditing = true;
    this.dirty = true;
  }
  protected async publishRecovery() {
    try {
      await this.service.publish(this.recovery(), this.recoveryRevision, this.editorPath());
      this.dirty = false;
      this.error.set('');
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected async retryRecovery() {
    try {
      await this.commands.retry();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected discardRecovery() {
    this.recoveryEditing = false;
    this.dirty = false;
    this.recovery.set('');
    this.render();
  }
  private render() {
    if (!this.root || !this.react || !this.view) return;
    if (this.recoveryEditing) {
      if (
        this.commands.completion() !== this.recoveryCompletion &&
        (this.commands.status().startsWith('Saved') ||
          this.commands.status().startsWith('Save recovered'))
      ) {
        this.recoveryEditing = false;
        this.dirty = false;
      } else {
        if (this.recoveryRevision !== this.vault.revision(this.editorPath()))
          this.error.set(
            'The app changed remotely. Your recovery draft is preserved. Copy it before discarding, or retry the original pending publication.',
          );
        return;
      }
    }
    try {
      const active = this.resolveTarget(),
        source = this.vault.text(active.path),
        app = parseAppComposition(source);
      this.error.set('');
      const context = this.vault.contextId(),
        account = this.auth.contextId(),
        current = () =>
          this.alive && context === this.vault.contextId() && account === this.auth.contextId();
      this.root.render(
        this.react.createElement(this.view.CompositionApp, {
          key: context + ':' + account + ':' + active.id,
          source,
          appPath: active.path,
          revision: this.vault.revision(active.path),
          revisions: Object.fromEntries(
            this.vault
              .filePaths()
              .filter(
                (p) =>
                  p.endsWith('.database.json') || p.toLowerCase().endsWith('.app-component.json'),
              )
              .map((path) => [path, this.vault.revision(path)]),
          ),
          promoteDefinition: async (node, id, name, path, appRevision) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.service.authorDefinition('promote', {
              node,
              id,
              name,
              path,
              appRevision,
              appPath: active.path,
            });
          },
          publishDefinition: async (path, source, appRevision, expectedRevision) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.service.authorDefinition('prepare', {
              path,
              source,
              appRevision,
              expectedRevision,
              appPath: active.path,
            });
          },
          mutate: async (change, appRevision, dataRevision) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.service.mutate(change, appRevision, dataRevision, active.path);
          },
          invokeConnector: async (connector, capability, payload) => {
            if (!current()) throw Error('Account or vault changed.');
            return this.service.invokeConnector(connector, capability, payload);
          },
          invokeNative: async (plugin, method, payload) => {
            if (!current()) throw Error('Account or vault changed.');
            return this.service.invokeNative(plugin, method, payload);
          },
          assets: this.vault
            .files()
            .filter((f) => f.kind === 'file')
            .map((f) => ({ path: f.path, size: f.size })),
          uploadFile: async (action, property, revision, file) => {
            if (!current()) throw Error('Account or vault changed.');
            return this.service.uploadFile(action, property, revision, file, active.path);
          },
          downloadFile: async (path) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.service.downloadFile(path);
          },
          files: Object.fromEntries(
            this.vault
              .filePaths()
              .filter(
                (p) =>
                  p.endsWith('.database.json') ||
                  p.endsWith('.component.json') ||
                  p.toLowerCase().endsWith('.app-component.json'),
              )
              .map((path) => [path, this.vault.text(path)]),
          ),
          screen: this.query().get('screen') ?? app.startScreen,
          design: this.query().get('design') === '1',
          writable:
            this.vault.writable() && this.vault.kind() === 'server' && this.commands.ready(),
          busy: this.commands.busy() || this.service.preparing(),
          pending: !!this.commands.pending(),
          completion: this.commands.completion(),
          draftScope: this.commands.storageScope(),
          error: this.commands.error(),
          status: this.commands.status(),
          canUndo: !!this.commands.undoKey(),
          navigate: (screen, design) => {
            if (current())
              void this.router.navigate([], {
                relativeTo: this.route,
                queryParams: { screen, design: design ? '1' : null, builder: null },
                queryParamsHandling: 'merge',
              });
          },
          openVault: this.openVault,
          open: (path) => {
            if (this.dirty) {
              this.commands.error.set('Publish or discard the app draft first.');
              return;
            }
            if (current() && this.vault.filePaths().includes(path))
              void this.router.navigate(['/v', this.vault.name(), ...path.split('/')]);
          },
          save: async (text, revision) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.service.publish(text, revision, active.path);
          },
          retry: () => {
            if (current()) void this.commands.retry().catch(() => {});
          },
          discardPending: () => {
            if (current())
              void this.commands.forget().catch((e) => this.commands.error.set(e.message));
          },
          undo: () => {
            if (current()) void this.commands.undo();
          },
          dirty: (value) => {
            if (current()) this.dirty = value;
          },
          hostScheme: this.hostScheme(),
          vaultStyles: this.vault.text(STYLE_PATH),
          sharePreview: async (path, text) => {
            if (!current()) throw Error('Account or vault changed.');
            parsePreviewSnapshot(text);
            if (this.vault.text(path)) throw Error('A preview with that id already exists.');
            await this.commands.run([{ kind: 'create', path, text }]);
          },
          appsSource: this.vault.text(APPS_PATH),
          appSources: Object.fromEntries(
            this.vault
              .filePaths()
              .filter((path) => path.endsWith('.app.json'))
              .map((path) => [path, this.vault.text(path)]),
          ),
          appId: active.id,
          switchApp: async (id) => {
            if (!current()) throw Error('Account or vault changed.');
            const text = switchVaultApp(this.vault.text(APPS_PATH), id, this.vault.writable());
            await this.commands.run([
              {
                kind: 'update',
                path: APPS_PATH,
                text,
                expectedRevision: this.vault.revision(APPS_PATH),
              },
            ]);
          },
          addApp: async (title) => {
            if (!current()) throw Error('Account or vault changed.');
            const id = title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '')
              .slice(0, 24);
            if (!/^[a-z]/.test(id)) throw Error('Start the app name with a letter.');
            const ops = addVaultApp(this.vault.text(APPS_PATH), id, title).map((op) =>
              op.kind === 'update'
                ? { ...op, expectedRevision: this.vault.revision(op.path) }
                : op,
            );
            await this.commands.run(ops);
          },
          saveStyles: async (source) => {
            if (!current()) throw Error('Account or vault changed.');
            const text = normalizeVaultStyles(source);
            const existing = this.vault.text(STYLE_PATH);
            await this.commands.run([
              existing
                ? {
                    kind: 'update',
                    path: STYLE_PATH,
                    text,
                    expectedRevision: this.vault.revision(STYLE_PATH),
                  }
                : { kind: 'create', path: STYLE_PATH, text },
            ]);
          },
        }),
      );
    } catch (e) {
      this.root.render(null);
      this.error.set((e as Error).message);
      if (!this.recoveryEditing) {
        this.recovery.set(this.vault.text(this.editorPath()));
        this.recoveryRevision = this.vault.revision(this.editorPath());
      }
    }
  }
}
