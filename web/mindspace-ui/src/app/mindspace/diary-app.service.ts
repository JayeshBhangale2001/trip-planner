import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { VaultService } from './vault.service';
import { AppCommandService } from './app-command.service';
import {
  APP_PATH,
  appStarter,
  prepareDiaryChange,
  parseAppManifest,
  type DiaryChange,
} from './lib/diary-app';
import { DIARY_APP_ID, DIARY_PAGE_PATH, appPageSource } from './lib/app-pages';
@Injectable({ providedIn: 'root' })
export class DiaryAppService {
  readonly vault = inject(VaultService);
  private readonly router = inject(Router);
  private readonly commands = inject(AppCommandService);
  readonly completion = this.commands.completion;
  readonly ready = this.commands.ready;
  readonly busy = this.commands.busy;
  readonly error = this.commands.error;
  readonly status = this.commands.status;
  readonly pending = this.commands.pending;
  readonly undoKey = this.commands.undoKey;
  activate() {
    return this.commands.activate();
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
  async install() {
    if (this.busy()) return;
    try {
      await this.activate();
      const ops = [...appStarter().operations];
      if (!this.vault.filePaths().includes(DIARY_PAGE_PATH)) {
        ops.push({ kind: 'create', path: DIARY_PAGE_PATH, text: appPageSource(DIARY_APP_ID) });
      }
      await this.commands.run(ops);
      await this.router.navigate(['/v', this.vault.name(), ...DIARY_PAGE_PATH.split('/')], {
        queryParams: { app: 'today' },
      });
    } catch (e) {
      this.error.set((e as Error).message);
      throw e;
    }
  }
  async save(change: DiaryChange, revision: number) {
    const m = parseAppManifest(this.vault.text(APP_PATH)),
      path = change.kind === 'goal' ? m.goals : m.entries;
    if (this.vault.dirty(path) || this.vault.revision(path) !== revision)
      throw Error(
        'This database changed while the form was open. Cancel and reopen to use its latest version. Your inputs are still here.',
      );
    const op = prepareDiaryChange(
      this.vault.text(APP_PATH),
      this.vault.text(path),
      revision,
      change,
      new Date().toISOString(),
    );
    await this.commands.run([op]);
  }
}
