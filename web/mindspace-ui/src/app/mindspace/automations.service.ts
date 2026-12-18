import { Injectable, DestroyRef, effect, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { VaultApi } from './vault-api';
import { VaultService } from './vault.service';
import type { AutomationInput, AutomationRun, AutomationView } from './lib/automations';

@Injectable({ providedIn: 'root' })
export class AutomationsService {
  readonly items = signal<AutomationView[]>([]);
  readonly runs = signal<AutomationRun[]>([]);
  readonly error = signal('');
  readonly clock = signal(Date.now());
  private readonly auth = inject(AuthService);
  private readonly vault = inject(VaultService);
  private readonly api = new VaultApi(this.auth);
  private generation = 0;
  private refreshSequence = 0;

  constructor() {
    effect(() => {
      const active = this.auth.account() && !!this.auth.token() && this.vault.kind() === 'server';
      this.vault.name();
      const generation = ++this.generation;
      this.items.set([]);
      this.runs.set([]);
      if (active) void this.refresh(generation);
    });
    const timer = setInterval(() => {
      this.clock.set(Date.now());
    }, 60000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  async refresh(generation = this.generation): Promise<void> {
    if (!this.auth.account() || this.vault.kind() !== 'server') return;
    const sequence = ++this.refreshSequence;
    try {
      const items = await this.api.automations(this.vault.name());
      if (generation !== this.generation || sequence !== this.refreshSequence) return;
      this.items.set(items);
      this.error.set('');
      this.clock.set(Date.now());
    } catch (error) {
      if (generation === this.generation) this.error.set((error as Error).message);
    }
  }

  async save(input: AutomationInput, id?: string, revision?: number): Promise<void> {
    try {
      await this.api.saveAutomation(this.vault.name(), input, id, revision);
      await this.refresh();
    } catch (e) {
      this.error.set((e as Error).message);
      throw e;
    }
  }

  async loadRuns(): Promise<void> {
    if (!this.auth.account() || this.vault.kind() !== 'server') return;
    try {
      this.runs.set(await this.api.automationRuns(this.vault.name()));
      this.error.set('');
    } catch (e) {
      this.error.set((e as Error).message);
      throw e;
    }
  }

  async runDue(): Promise<AutomationRun[]> {
    try {
      const runs = await this.api.runDueAutomations(this.vault.name());
      await this.loadRuns();
      await this.refresh();
      return runs;
    } catch (e) {
      this.error.set((e as Error).message);
      throw e;
    }
  }

  async setEnabled(item: AutomationView, enabled: boolean): Promise<void> {
    try {
      await this.api.setAutomationEnabled(this.vault.name(), item.rule.id, enabled, item.rule.revision);
      await this.refresh();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async remove(item: AutomationView): Promise<void> {
    try {
      await this.api.deleteAutomation(this.vault.name(), item.rule.id);
      await this.refresh();
      await this.loadRuns();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async retryRun(run: AutomationRun): Promise<void> {
    try {
      await this.api.retryAutomationRun(this.vault.name(), run.id);
      await this.loadRuns();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  async cancelRun(run: AutomationRun): Promise<void> {
    try {
      await this.api.cancelAutomationRun(this.vault.name(), run.id);
      await this.loadRuns();
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }
}
