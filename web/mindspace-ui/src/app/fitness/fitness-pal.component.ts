import {
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../mindspace/auth.service';
import { diaryDate, localDiaryDate } from '../mindspace/lib/diary-app';
import { isNativeApp } from '../mindspace/lib/platform';
import { VaultService } from '../mindspace/vault.service';
import { loadPageState, pageStateKey, savePageState } from '../mindspace/lib/app-page-state';
import { FitnessPalService } from './fitness-pal.service';
import type { FitnessTab, ThemeChoice } from './fitness-pal.react';

const THEME_KEY = 'mindspace-theme';

function systemScheme(): 'light' | 'dark' {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function readThemeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    /* ignore storage errors */
  }
  return 'system';
}

function resolveDocumentTheme(choice: ThemeChoice): 'light' | 'dark' {
  return choice === 'system' ? systemScheme() : choice;
}

@Component({
  selector: 'app-fitness-pal',
  template: `<div #surface></div>
    @if (error()) {
      <section role="alert" style="padding: 24px">
        <p>{{ error() }}</p>
        <button type="button" (click)="openVaultFiles()">Open Vault files</button>
      </section>
    }`,
  styles: `
    :host {
      display: block;
      min-width: 0;
      height: 100%;
      overflow: auto;
    }
  `,
})
export class FitnessPalComponent {
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly hostEl = inject(ElementRef<HTMLElement>);
  private readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly fp = inject(FitnessPalService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });

  private readonly loaded = signal(false);
  private readonly hostScheme = signal<'light' | 'dark'>(
    typeof document !== 'undefined' && document.documentElement.dataset['theme'] === 'dark'
      ? 'dark'
      : 'light',
  );
  private readonly themeChoice = signal<ThemeChoice>(readThemeChoice());
  private readonly hasSheet = signal(false);
  private readonly closeSignal = signal(0);
  protected readonly error = signal('');

  private alive = true;
  private scrollRestored = false;
  private hideHandler?: () => void;
  private pageHideHandler?: () => void;
  private scrollHandler?: () => void;

  /** Per-tab scroll position for this app page, restored on return. */
  private scrollKey(): string {
    const file = this.route.snapshot.paramMap.get('file') ?? '';
    return pageStateKey(this.vault.name(), file || 'fitness-pal');
  }

  private saveScroll(): void {
    try {
      const el = this.hostEl.nativeElement;
      savePageState(sessionStorage, this.scrollKey(), { scrollTop: el.scrollTop });
    } catch {
      /* storage unavailable: scroll simply resets */
    }
  }

  private restoreScroll(): void {
    if (this.scrollRestored) return;
    this.scrollRestored = true;
    try {
      const saved = loadPageState(sessionStorage, this.scrollKey())?.scrollTop;
      if (saved === undefined) return;
      const apply = () => {
        const el = this.hostEl.nativeElement;
        if (el.scrollTop !== saved) el.scrollTop = saved;
      };
      apply();
      setTimeout(apply, 60);
      setTimeout(apply, 300);
    } catch {
      /* storage unavailable */
    }
  }
  private backHandle?: { remove: () => Promise<void> };
  private themeObserver?: MutationObserver;
  private onlineHandler?: () => void;
  private root?: import('react-dom/client').Root;
  private react?: typeof import('react');
  private view?: typeof import('./fitness-pal.react');

  constructor() {
    if (typeof document !== 'undefined') {
      this.themeObserver = new MutationObserver(() => {
        this.hostScheme.set(document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light');
      });
      this.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
    }
    if (typeof window !== 'undefined') {
      this.onlineHandler = () => {
        void this.fp.flushOfflineQueue().catch((e) => {
          this.fp.error.set(e instanceof Error ? e.message : 'Failed to sync offline queue.');
        });
      };
      window.addEventListener('online', this.onlineHandler);
      // Leaving full-screen keeps this component mounted; route changes,
      // tab hides and pagehide unmount/hide it — save scroll in all cases so
      // returning restores the same place. Drafts/sheets persist in React.
      this.pageHideHandler = () => this.saveScroll();
      window.addEventListener('pagehide', this.pageHideHandler);
      this.hideHandler = () => {
        if (document.visibilityState === 'hidden') this.saveScroll();
      };
      document.addEventListener('visibilitychange', this.hideHandler);
      this.scrollHandler = () => this.saveScroll();
      this.hostEl.nativeElement.addEventListener('scroll', this.scrollHandler, { passive: true });
    }
    void this.bindBack().catch(() => {});

    inject(DestroyRef).onDestroy(() => {
      this.saveScroll();
      if (typeof window !== 'undefined') {
        if (this.pageHideHandler) window.removeEventListener('pagehide', this.pageHideHandler);
        if (this.hideHandler) document.removeEventListener('visibilitychange', this.hideHandler);
        if (this.scrollHandler)
          this.hostEl.nativeElement.removeEventListener('scroll', this.scrollHandler);
      }
      this.alive = false;
      this.themeObserver?.disconnect();
      if (typeof window !== 'undefined' && this.onlineHandler) {
        window.removeEventListener('online', this.onlineHandler);
      }
      this.root?.unmount();
      void this.backHandle?.remove();
    });

    effect(() => {
      this.vault.contextId();
      this.auth.contextId();
      untracked(() => void this.fp.activate().catch((e) => this.fp.error.set((e as Error).message)));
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
      this.hostScheme();
      this.themeChoice();
      this.closeSignal();
      this.fp.busy();
      this.fp.error();
      this.fp.status();
      this.fp.statusSeq();
      this.fp.pending();
      this.fp.undoKey();
      this.fp.completion();
      this.fp.ready();
      this.fp.queuedLogs();
      this.fp.syncingQueue();
      untracked(() => this.render());
    });
  }

  private async bindBack() {
    if (!isNativeApp()) return;
    const { App } = await import('@capacitor/app');
    const handle = await App.addListener('backButton', ({ canGoBack }) => {
      if (this.hasSheet()) {
        this.closeSignal.update((n) => n + 1);
        return;
      }
      if (canGoBack) window.history.back();
      else void App.exitApp();
    });
    if (!this.alive) await handle.remove();
    else this.backHandle = handle;
  }

  private async mount() {
    try {
      const [rm, dm, view] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('./fitness-pal.react'),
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

  protected openVaultFiles = () => {
    // N6 hosts Fitness Pal on a normal app page; leave that page for Home
    // rather than toggling a root-only builder query that no longer applies.
    const name = this.vault.name();
    void this.router.navigate(name ? ['/v', name] : ['/']);
  };

  private render() {
    if (!this.root || !this.react || !this.view) return;
    try {
      const q = this.query();
      const rawTab = q.get('fp');
      const tab: FitnessTab =
        rawTab === 'diary' || rawTab === 'progress' || rawTab === 'more' ? rawTab : 'dashboard';
      let date = localDiaryDate();
      try {
        if (q.get('date')) date = diaryDate(q.get('date')!);
      } catch {
        /* Invalid date falls back to local today. */
      }

      const context = this.vault.contextId();
      const account = this.auth.contextId();
      const current = () =>
        this.alive && context === this.vault.contextId() && account === this.auth.contextId();
      const vaultDisplay = this.vault.displayName() || 'Fitness';

      this.restoreScroll();
      this.error.set('');
      this.root.render(
        this.react.createElement(this.view.FitnessPalApp, {
          key: `${context}:${account}`,
          completion: this.fp.completion(),
          vaultName: vaultDisplay,
          vaultInitial: vaultDisplay.trim().slice(0, 1).toUpperCase() || 'F',
          date,
          tab,
          hostScheme: this.hostScheme(),
          themeChoice: this.themeChoice(),
          writable: this.vault.writable() && this.vault.kind() === 'server' && this.fp.ready(),
          busy: this.fp.busy(),
          pending: !!this.fp.pending(),
          queuedCount: this.fp.queuedLogs().length,
          queuedErrors: this.fp.queuedLogs().filter((q) => !!q.error).map((q) => ({ key: q.key, label: q.label, error: q.error! })),
          syncingQueue: this.fp.syncingQueue(),
          error: this.fp.error(),
          status: this.fp.status(),
          statusSeq: this.fp.statusSeq(),
          canUndo: !!this.fp.undoKey(),
          files: this.fp.files(),
          closeSignal: this.closeSignal(),
          onSheetChange: (open) => this.hasSheet.set(open),
          onNavigate: (nextTab, nextDate) => {
            if (current()) {
              void this.router.navigate([], {
                relativeTo: this.route,
                queryParams: { fp: nextTab, date: nextDate, builder: null },
                queryParamsHandling: 'merge',
              });
            }
          },
          onThemeChoice: (choice) => {
            this.themeChoice.set(choice);
            try {
              localStorage.setItem(THEME_KEY, choice);
            } catch {
              /* ignore storage errors */
            }
            if (typeof document !== 'undefined') {
              const resolved = resolveDocumentTheme(choice);
              document.documentElement.dataset['theme'] = resolved;
              document.documentElement.style.colorScheme = resolved;
            }
          },
          onOpenVaultFiles: this.openVaultFiles,
          onRefresh: async () => {
            if (current()) await this.fp.refreshDay();
          },
          onSyncQueue: async () => {
            if (current()) await this.fp.flushOfflineQueue();
          },
          onDismissQueuedError: (key: string) => {
            if (current()) this.fp.dismissQueuedError(key);
          },
          onSignOut: async () => {
            await this.fp.signOut();
            void this.router.navigate(['/']);
          },
          onLogFood: async (input) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.logFood(input);
          },
          onUpdateEntry: async (patch) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.updateEntry(patch);
          },
          onDeleteEntry: async (id) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.deleteEntry(id);
          },
          onSetGoals: async (input) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.setGoals(input);
          },
          onLogWater: async (d, ml) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.logWater(d, ml);
          },
          onLogWeight: async (d, kg) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.logWeight(d, kg);
          },
          onLogExercise: async (input) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.logExercise(input);
          },
          onDeleteExercise: async (id) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.deleteExercise(id);
          },
          onCreateCustomFood: async (input) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.createCustomFood(input);
          },
          onCreateRecipe: async (input) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.createRecipe(input);
          },
          onLogRecipe: async (recipeId, d, meal, mult) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.logRecipe(recipeId, d, meal, mult);
          },
          onLookupBarcode: async (code) => {
            if (!current()) throw Error('Account or vault changed.');
            return this.fp.lookupAndCacheBarcode(code);
          },
          onSearchUsda: async (queryText) => {
            if (!current()) throw Error('Account or vault changed.');
            return this.fp.searchUsda(queryText);
          },
          onImportExternalFood: async (product) => {
            if (!current()) throw Error('Account or vault changed.');
            return this.fp.importExternalFood(product);
          },
          onToggleFavorite: async (foodId) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.toggleFavorite(foodId);
          },
          onCopyYesterday: async (d) => {
            if (!current()) throw Error('Account or vault changed.');
            await this.fp.copyYesterday(d);
          },
          onRetry: () => {
            if (current()) void this.fp.retry().catch(() => {});
          },
          onForget: () => {
            if (current()) void this.fp.forget().catch((e) => this.fp.error.set((e as Error).message));
          },
          onUndo: () => {
            if (current()) void this.fp.undo();
          },
          onDismissStatus: () => {
            if (current()) this.fp.dismissStatus();
          },
        }),
      );
    } catch (e) {
      this.root.render(null);
      this.error.set((e as Error).message);
    }
  }
}
