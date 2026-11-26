import { isNativeApp } from './lib/platform';
import {
  Component,
  ElementRef,
  viewChild,
  inject,
  effect,
  signal,
  untracked,
  DestroyRef,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { VaultService } from './vault.service';
import { AuthService } from './auth.service';
import { DiaryAppService } from './diary-app.service';
import {
  APP_PATH,
  parseAppManifest,
  diarySummary,
  localDiaryDate,
  diaryDate,
} from './lib/diary-app';
@Component({
  selector: 'app-diary-app',
  template: `<div #surface></div>
    @if (error()) {
      <section role="alert">
        <p>{{ error() }}</p>
        <button (click)="builder()">Open builder to repair app data</button>
      </section>
    }`,
  styles: `
    :host {
      display: block;
      min-width: 0;
      height: 100%;
      overflow: auto;
    }
    section[role='alert'] {
      padding: 24px;
    }
  `,
})
export class DiaryAppComponent {
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly app = inject(DiaryAppService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly loaded = signal(false);
  protected readonly error = signal('');
  private alive = true;
  private backHandle?: { remove: () => Promise<void> };
  private async bindBack() {
    if (!isNativeApp()) return;
    const { App } = await import('@capacitor/app');
    const handle = await App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) window.history.back();
      else void App.exitApp();
    });
    if (!this.alive) await handle.remove();
    else this.backHandle = handle;
  }
  private root?: import('react-dom/client').Root;
  private react?: typeof import('react');
  private view?: typeof import('./diary-app.react');
  constructor() {
    void this.bindBack().catch(() => {});
    inject(DestroyRef).onDestroy(() => {
      this.alive = false;
      this.root?.unmount();
      void this.backHandle?.remove();
    });
    effect(() => {
      this.vault.contextId();
      this.auth.contextId();
      untracked(() => void this.app.activate().catch((e) => this.app.error.set(e.message)));
    });
    effect(() => {
      this.host();
      untracked(() => void this.mount());
    });
    effect(() => {
      this.loaded();
      this.vault.texts();
      this.vault.writable();
      this.vault.files();
      this.vault.contextId();
      this.auth.contextId();
      this.query();
      this.app.busy();
      this.app.error();
      this.app.status();
      this.app.pending();
      this.app.undoKey();
      this.app.completion();
      this.app.ready();
      untracked(() => this.render());
    });
  }
  private async mount() {
    try {
      const [rm, dm, view] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('./diary-app.react'),
      ]);
      if (!this.alive) return;
      this.react = (rm as unknown as { default?: typeof import('react') }).default ?? rm;
      const dom = (dm as unknown as { default?: typeof import('react-dom/client') }).default ?? dm;
      this.view = view;
      this.root = dom.createRoot(this.host().nativeElement);
      this.loaded.set(true);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
  protected builder = () => {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { builder: '1', app: null, date: null },
      queryParamsHandling: 'merge',
    });
  };
  private render() {
    if (!this.root || !this.react || !this.view) return;
    try {
      const manifest = parseAppManifest(this.vault.text(APP_PATH));
      const q = this.query();
      let date = localDiaryDate();
      try {
        if (q.get('date')) date = diaryDate(q.get('date')!);
      } catch {
        /* Invalid route date falls back to local today. */
      }
      const summary = diarySummary(
        this.vault.text(manifest.entries),
        this.vault.text(manifest.goals),
        date,
      );
      this.error.set('');
      const context = this.vault.contextId(),
        account = this.auth.contextId(),
        current = () =>
          this.alive && context === this.vault.contextId() && account === this.auth.contextId();
      this.root.render(
        this.react.createElement(this.view.DiaryApp, {
          key: context + ':' + account,
          manifest,
          date,
          summary,
          screen: q.get('app') === 'diary' ? 'diary' : 'today',
          revision: this.vault.revision(manifest.entries),
          goalRevision: this.vault.revision(manifest.goals),
          writable: this.vault.writable() && this.vault.kind() === 'server' && this.app.ready(),
          busy: this.app.busy(),
          pending: !!this.app.pending(),
          error: this.app.error(),
          status: this.app.status(),
          canUndo: !!this.app.undoKey(),
          completion: this.app.completion(),
          builder: this.builder,
          navigate: (screen, d) => {
            if (current())
              void this.router.navigate([], {
                relativeTo: this.route,
                queryParams: { app: screen, date: d, builder: null },
                queryParamsHandling: 'merge',
              });
          },
          save: async (change, revision) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.app.save(change, revision);
          },
          retry: () => {
            if (current()) void this.app.retry().catch(() => {});
          },
          forget: () => {
            if (current()) void this.app.forget().catch((e) => this.app.error.set(e.message));
          },
          undo: () => {
            if (current()) void this.app.undo();
          },
        }),
      );
    } catch (e) {
      this.root.render(null);
      this.error.set((e as Error).message);
    }
  }
}
