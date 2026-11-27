import { expenseStarter, type AppRecordChange } from './lib/app-records';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { VaultService } from './vault.service';
import { VaultApi } from './vault-api';
import { AuthService } from './auth.service';
import { AppCommandService } from './app-command.service';
import { compositionStarter } from './lib/app-composition';
@Injectable({ providedIn: 'root' })
export class AppCompositionService {
  readonly preparing = signal(false);
  readonly commands = inject(AppCommandService);
  private readonly vault = inject(VaultService);
  private readonly auth = inject(AuthService);
  private readonly api = new VaultApi(this.auth);
  private readonly router = inject(Router);
  async install(template = 'hub') {
    try {
      await this.commands.activate();
      const s = template === 'expenses' ? expenseStarter() : compositionStarter();
      await this.commands.run(s.files.map((f) => ({ kind: 'create', path: f.path, text: f.text })));
      await this.router.navigate(['/v', this.vault.name()], {
        queryParams: { screen: s.app.startScreen, design: '1' },
      });
    } catch (e) {
      this.commands.error.set((e as Error).message);
      throw e;
    }
  }
  async mutate(change: AppRecordChange, appRevision: number, dataRevision: number) {
    if (this.preparing() || this.commands.busy()) throw Error('A save is already running.');
    this.preparing.set(true);
    try {
      const context = this.vault.contextId(),
        account = this.auth.contextId();
      const op = await this.api.content<{
        kind: string;
        path: string;
        text: string;
        expectedRevision: number;
      }>('apps/records/prepare', { change, appRevision, dataRevision, vault: this.vault.name() });
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('Account or vault changed.');
      if (this.vault.dirty(op.path)) throw Error('Resolve the database draft before saving.');
      await this.commands.run([op]);
    } finally {
      this.preparing.set(false);
    }
  }
  async publish(source: string, revision: number) {
    if (this.preparing() || this.commands.busy()) throw Error('A publication is already running.');
    this.preparing.set(true);
    try {
      if (this.vault.dirty('Mindspace.app.json'))
        throw Error('Resolve the app file draft before publication.');
      const context = this.vault.contextId(),
        account = this.auth.contextId();
      const op = await this.api.content<{
        kind: string;
        path: string;
        text: string;
        expectedRevision: number;
      }>('apps/composition/prepare', {
        source,
        expectedRevision: revision,
        vault: this.vault.name(),
      });
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('Account or vault changed.');
      await this.commands.run([op]);
    } finally {
      this.preparing.set(false);
    }
  }
}
