import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AppCommandService } from '../mindspace/app-command.service';
import { AuthService } from '../mindspace/auth.service';
import { isNativeApp } from '../mindspace/lib/platform';
import { VaultApi } from '../mindspace/vault-api';
import { VaultService } from '../mindspace/vault.service';
import {
  FITNESS_PAL_APP_ID,
  FITNESS_PAL_PAGE_PATH,
  appPageSource,
} from '../mindspace/lib/app-pages';
import {
  FITNESS_FILES,
  fitnessPalStarter,
  prepareCacheExternalFood,
  prepareCopyYesterday,
  prepareCreateCustomFood,
  prepareCreateRecipe,
  prepareDeleteDiaryEntry,
  prepareDeleteExercise,
  prepareLogExercise,
  prepareLogRecipe,
  prepareLogWater,
  prepareLogWeight,
  prepareSetGoals,
  prepareToggleFavorite,
  prepareUpdateDiaryEntry,
  resolveAndPrepareLogFood,
  type FitnessFilesInput,
  type FitnessOperation,
  type FoodBasis,
  type FpMeal,
} from '../mindspace/lib/fitness-pal';

export interface LogFoodCallInput {
  date: string;
  items: {
    text?: string;
    food_id?: string;
    quantity: number;
    unit: string;
    meal: FpMeal;
    estimate?: boolean;
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
  }[];
}

export interface QueuedLogFood {
  key: string;
  operations: FitnessOperation[];
  label: string;
  queuedAt: string;
  error?: string;
}

async function triggerLightHaptic() {
  if (!isNativeApp()) return;
  try {
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    /* Skip haptics when plugin is unavailable. */
  }
}

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return err instanceof TypeError || /failed to fetch|network|offline|load failed/i.test(msg);
}

@Injectable({ providedIn: 'root' })
export class FitnessPalService {
  readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly commands = inject(AppCommandService);
  private readonly api = new VaultApi(this.auth);

  readonly completion = this.commands.completion;
  readonly ready = this.commands.ready;
  readonly busy = this.commands.busy;
  readonly error = this.commands.error;
  readonly status = this.commands.status;
  readonly statusSeq = this.commands.statusSeq;
  readonly pending = this.commands.pending;
  readonly undoKey = this.commands.undoKey;
  readonly queuedLogs = signal<QueuedLogFood[]>([]);
  readonly syncingQueue = signal(false);

  private queueKey() {
    const scope = this.commands.storageScope() || this.vault.name() || 'default';
    return `fp-offline-queue:${scope}`;
  }

  private loadQueue() {
    try {
      const raw = localStorage.getItem(this.queueKey());
      const parsed = raw ? (JSON.parse(raw) as QueuedLogFood[]) : [];
      this.queuedLogs.set(
        Array.isArray(parsed)
          ? parsed.filter((q) => typeof q?.key === 'string' && Array.isArray(q?.operations))
          : [],
      );
    } catch {
      this.queuedLogs.set([]);
    }
  }

  private saveQueue(items: QueuedLogFood[]) {
    this.queuedLogs.set(items);
    try {
      if (items.length === 0) localStorage.removeItem(this.queueKey());
      else localStorage.setItem(this.queueKey(), JSON.stringify(items));
    } catch {
      /* ignore quota errors */
    }
  }

  dismissQueuedError(key: string) {
    this.saveQueue(this.queuedLogs().filter((q) => q.key !== key));
  }

  async activate() {
    await this.commands.activate();
    this.loadQueue();
  }
  retry() {
    return this.commands.retry();
  }
  forget() {
    return this.commands.forget();
  }
  undo() {
    return this.commands.undo();
  }

  dismissStatus() {
    this.commands.dismissStatus();
  }

  /** Pull-to-refresh only reloads vault files; it never submits queued offline writes. */
  async refreshDay() {
    await this.vault.refresh();
  }

  async signOut() {
    await this.vault.signOut();
  }

  files(): FitnessFilesInput {
    return {
      foods: this.vault.text(FITNESS_FILES.foods),
      servings: this.vault.text(FITNESS_FILES.servings),
      diary: this.vault.text(FITNESS_FILES.diary),
      goals: this.vault.text(FITNESS_FILES.goals),
      weight: this.vault.text(FITNESS_FILES.weight),
      water: this.vault.text(FITNESS_FILES.water),
      exercise: this.vault.text(FITNESS_FILES.exercise),
      recipes: this.vault.text(FITNESS_FILES.recipes),
      recipeItems: this.vault.text(FITNESS_FILES.recipeItems),
      recents: this.vault.text(FITNESS_FILES.recents),
      favorites: this.vault.text(FITNESS_FILES.favorites),
    };
  }

  private assertWritableRevision(path: string): number {
    const rev = this.vault.revision(path);
    if (this.vault.dirty(path) || rev < 1) {
      throw Error(`"${path}" is not synced yet. Refresh before saving.`);
    }
    return rev;
  }

  private ensureCreateOrUpdate(op: FitnessOperation): FitnessOperation {
    if (!this.vault.text(op.path)) {
      return { kind: 'create', path: op.path, text: op.text };
    }
    return op;
  }

  private buildFullOps(rawOps: FitnessOperation[]): FitnessOperation[] {
    const missingStarter = fitnessPalStarter(this.vault.filePaths()).operations.filter(
      (o) => !rawOps.some((r) => r.path === o.path),
    );
    return [
      ...missingStarter.map((o) => ({ kind: 'create' as const, path: o.path, text: o.text })),
      ...rawOps.map((o) => this.ensureCreateOrUpdate(o)),
    ];
  }

  private async runOps(rawOps: FitnessOperation[], key?: string) {
    await this.commands.run(this.buildFullOps(rawOps), key);
  }

  async install() {
    if (this.busy()) return;
    try {
      await this.activate();
      const ops = [...fitnessPalStarter(this.vault.filePaths()).operations];
      if (!this.vault.filePaths().includes(FITNESS_PAL_PAGE_PATH)) {
        ops.push({
          kind: 'create',
          path: FITNESS_PAL_PAGE_PATH,
          text: appPageSource(FITNESS_PAL_APP_ID),
        });
      }
      if (ops.length > 0) {
        await this.commands.run(ops);
      }
      await this.router.navigate(
        ['/v', this.vault.name(), ...FITNESS_PAL_PAGE_PATH.split('/')],
        {
          queryParams: { fp: 'dashboard', builder: null },
        },
      );
    } catch (e) {
      this.error.set((e as Error).message);
      throw e;
    }
  }

  private prepareLogOps(input: LogFoodCallInput) {
    const diaryRev = this.vault.text(FITNESS_FILES.diary)
      ? this.assertWritableRevision(FITNESS_FILES.diary)
      : 1;
    const recentsRev = this.vault.text(FITNESS_FILES.recents)
      ? this.vault.revision(FITNESS_FILES.recents)
      : 0;
    const res = resolveAndPrepareLogFood(
      this.files(),
      { diary: diaryRev, recents: recentsRev },
      input,
      new Date().toISOString(),
      { allowCustomServingLabel: true },
    );
    if (res.status !== 'logged') {
      const firstIssue = res.items.find((i) => i.status !== 'resolved');
      throw Error(firstIssue && 'message' in firstIssue ? firstIssue.message : 'Choose a specific food item.');
    }
    return {
      operations: this.buildFullOps(res.operations),
      label: res.entries.map((e) => e.label).join(', ') || 'Food log',
    };
  }

  async logFood(input: LogFoodCallInput) {
    const { operations, label } = this.prepareLogOps(input);
    const key = 'fp-' + crypto.randomUUID();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.saveQueue([
        ...this.queuedLogs(),
        { key, operations, label, queuedAt: new Date().toISOString() },
      ]);
      this.status.set('Offline: queued food log to send once when online.');
      return;
    }
    try {
      await this.commands.run(operations, key);
      void triggerLightHaptic();
    } catch (e) {
      if (isNetworkFailure(e)) {
        if (this.pending()?.key === key) await this.commands.forget();
        this.saveQueue([
          ...this.queuedLogs(),
          { key, operations, label, queuedAt: new Date().toISOString() },
        ]);
        this.error.set('');
        this.status.set('Connection unavailable: queued food log to send once when online.');
        return;
      }
      throw e;
    }
  }

  async flushOfflineQueue() {
    if (this.syncingQueue() || this.busy() || this.queuedLogs().length === 0) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    this.syncingQueue.set(true);
    const errors: string[] = [];
    let anySaved = false;
    try {
      const snapshot = [...this.queuedLogs()];
      const nextQueue: QueuedLogFood[] = [];
      for (let idx = 0; idx < snapshot.length; idx++) {
        const item = snapshot[idx]!;
        try {
          await this.api.submitCommand(this.vault.name(), item.key, item.operations);
          anySaved = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/already exists|already applied/i.test(msg)) {
            anySaved = true;
            continue;
          }
          if (isNetworkFailure(err)) {
            errors.push(`${item.label}: ${msg}`);
            nextQueue.push({ ...item, error: msg });
            // Keep remaining items in queue as-is when offline drops again
            for (let j = idx + 1; j < snapshot.length; j++) nextQueue.push(snapshot[j]!);
            break;
          }
          // Non-network error: show error and continue flushing the remaining items
          errors.push(`${item.label}: ${msg}`);
          nextQueue.push({ ...item, error: msg });
        }
      }
      this.saveQueue(nextQueue);
      if (anySaved) {
        await this.vault.refresh();
        this.completion.update((n) => n + 1);
        this.status.set('Synced offline food logs.');
        void triggerLightHaptic();
      }
      if (errors.length > 0) {
        this.error.set(errors.join(' · '));
      }
    } finally {
      this.syncingQueue.set(false);
    }
  }

  async updateEntry(patch: {
    id: string;
    meal?: FpMeal;
    quantity?: number;
    unit?: string;
    food_id?: string;
    calories?: number;
    protein?: number;
    carbs?: number;
    fat?: number;
  }) {
    const rev = this.assertWritableRevision(FITNESS_FILES.diary);
    const op = prepareUpdateDiaryEntry(
      this.files(),
      rev,
      patch,
      new Date().toISOString(),
      { allowCustomServingLabel: true },
    );
    await this.runOps([op]);
  }

  async deleteEntry(id: string) {
    const rev = this.assertWritableRevision(FITNESS_FILES.diary);
    const op = prepareDeleteDiaryEntry(this.files(), rev, id);
    await this.runOps([op]);
  }

  async setGoals(input: { date: string; calories: number; protein: number; carbs: number; fat: number }) {
    const rev = this.vault.text(FITNESS_FILES.goals)
      ? this.assertWritableRevision(FITNESS_FILES.goals)
      : 1;
    const op = prepareSetGoals(this.files(), rev, input, new Date().toISOString());
    await this.runOps([op]);
  }

  async logWater(date: string, ml: number) {
    const rev = this.vault.text(FITNESS_FILES.water)
      ? this.assertWritableRevision(FITNESS_FILES.water)
      : 1;
    const op = prepareLogWater(this.files(), rev, { date, ml }, new Date().toISOString());
    await this.runOps([op]);
    void triggerLightHaptic();
  }

  async logWeight(date: string, kg: number) {
    const rev = this.vault.text(FITNESS_FILES.weight)
      ? this.assertWritableRevision(FITNESS_FILES.weight)
      : 1;
    const op = prepareLogWeight(this.files(), rev, { date, kg }, new Date().toISOString());
    await this.runOps([op]);
    void triggerLightHaptic();
  }

  async logExercise(input: { date: string; name: string; minutes: number; calories?: number | null }) {
    const rev = this.vault.text(FITNESS_FILES.exercise)
      ? this.assertWritableRevision(FITNESS_FILES.exercise)
      : 1;
    const op = prepareLogExercise(this.files(), rev, input, new Date().toISOString());
    await this.runOps([op]);
    void triggerLightHaptic();
  }

  async deleteExercise(id: string) {
    const rev = this.assertWritableRevision(FITNESS_FILES.exercise);
    const op = prepareDeleteExercise(this.files(), rev, id);
    await this.runOps([op]);
  }

  async createCustomFood(input: {
    name: string;
    brand?: string;
    basis?: FoodBasis;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    servingLabel: string;
    servingGrams: number;
  }) {
    const foodsRev = this.vault.text(FITNESS_FILES.foods)
      ? this.assertWritableRevision(FITNESS_FILES.foods)
      : 1;
    const servingsRev = this.vault.text(FITNESS_FILES.servings)
      ? this.assertWritableRevision(FITNESS_FILES.servings)
      : 1;
    const ops = prepareCreateCustomFood(
      this.files(),
      { foods: foodsRev, servings: servingsRev },
      input,
      new Date().toISOString(),
    );
    await this.runOps(ops);
  }

  async createRecipe(input: {
    name: string;
    servings?: number;
    items: { food_id: string; quantity: number; unit: string }[];
  }) {
    const recipesRev = this.vault.text(FITNESS_FILES.recipes)
      ? this.assertWritableRevision(FITNESS_FILES.recipes)
      : 1;
    const itemsRev = this.vault.text(FITNESS_FILES.recipeItems)
      ? this.assertWritableRevision(FITNESS_FILES.recipeItems)
      : 1;
    const ops = prepareCreateRecipe(
      this.files(),
      { recipes: recipesRev, recipeItems: itemsRev },
      input,
      new Date().toISOString(),
    );
    await this.runOps(ops);
  }

  async logRecipe(recipeId: string, date: string, meal: FpMeal, servingsMultiplier = 1) {
    const diaryRev = this.vault.text(FITNESS_FILES.diary)
      ? this.assertWritableRevision(FITNESS_FILES.diary)
      : 1;
    const recentsRev = this.vault.text(FITNESS_FILES.recents)
      ? this.vault.revision(FITNESS_FILES.recents)
      : 0;
    const res = prepareLogRecipe(
      this.files(),
      { diary: diaryRev, recents: recentsRev },
      { recipeId, date, meal, servingsMultiplier },
      new Date().toISOString(),
    );
    if (res.status !== 'logged') {
      throw Error('Could not resolve recipe ingredients.');
    }
    await this.runOps(res.operations);
    void triggerLightHaptic();
  }

  async lookupAndCacheBarcode(code: string): Promise<{ found: boolean; foodId?: string; incomplete?: boolean }> {
    const res = await this.api.lookupBarcode(code);
    if (!res.found || !res.product) return { found: false };
    const foodsRev = this.vault.text(FITNESS_FILES.foods)
      ? this.assertWritableRevision(FITNESS_FILES.foods)
      : 1;
    const servingsRev = this.vault.text(FITNESS_FILES.servings)
      ? this.assertWritableRevision(FITNESS_FILES.servings)
      : 1;
    const cached = prepareCacheExternalFood(
      this.files(),
      { foods: foodsRev, servings: servingsRev },
      res.product,
      new Date().toISOString(),
    );
    if (cached.operations.length > 0) {
      await this.runOps(cached.operations);
    }
    return { found: true, foodId: cached.foodId, incomplete: Boolean(res.product.incomplete) };
  }

  async searchUsda(query: string) {
    return this.api.searchUsda(query);
  }

  async importExternalFood(product: {
    name: string;
    brand?: string;
    source: 'usda' | 'off';
    sourceId: string;
    incomplete?: boolean;
    basis?: FoodBasis;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  }): Promise<string> {
    const foodsRev = this.vault.text(FITNESS_FILES.foods)
      ? this.assertWritableRevision(FITNESS_FILES.foods)
      : 1;
    const servingsRev = this.vault.text(FITNESS_FILES.servings)
      ? this.assertWritableRevision(FITNESS_FILES.servings)
      : 1;
    const cached = prepareCacheExternalFood(
      this.files(),
      { foods: foodsRev, servings: servingsRev },
      product,
      new Date().toISOString(),
    );
    if (cached.operations.length > 0) {
      await this.runOps(cached.operations);
    }
    return cached.foodId;
  }

  async toggleFavorite(foodId: string) {
    const rev = this.vault.text(FITNESS_FILES.favorites)
      ? this.assertWritableRevision(FITNESS_FILES.favorites)
      : 1;
    const op = prepareToggleFavorite(this.files(), rev, foodId, new Date().toISOString());
    await this.runOps([op]);
  }

  async copyYesterday(date: string) {
    const rev = this.assertWritableRevision(FITNESS_FILES.diary);
    const op = prepareCopyYesterday(this.files(), rev, date, new Date().toISOString());
    await this.runOps([op]);
  }
}
