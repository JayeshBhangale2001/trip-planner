import { exportFile } from './lib/file-export';
import { appFileName, type AppFileInfo } from './lib/app-file-policy';
import { expenseStarter, type AppRecordChange } from './lib/app-records';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { VaultService } from './vault.service';
import { VaultApi } from './vault-api';
import { AuthService } from './auth.service';
import { AppCommandService } from './app-command.service';
import { compositionStarter, parseAppComposition } from './lib/app-composition';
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
  async uploadFile(
    action: string,
    property: string,
    appRevision: number,
    file: File,
  ): Promise<AppFileInfo> {
    if (!this.vault.writable() || this.vault.kind() !== 'server')
      throw Error('File upload requires an editable server vault.');
    if (this.preparing() || this.commands.busy() || this.commands.pending())
      throw Error('Resolve the current save before uploading.');
    this.preparing.set(true);
    const context = this.vault.contextId(),
      account = this.auth.contextId(),
      vault = this.vault.name();
    try {
      if (file.size > 4_000_000) throw Error('Files are limited to 4 MB.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(Error('Could not read that file.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.readAsDataURL(file);
      });
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('Account or vault changed.');
      const result = await this.api.content<AppFileInfo>('apps/files/upload', {
        action,
        property,
        appRevision,
        name: file.name,
        base64,
        vault,
      });
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('Account or vault changed.');
      await this.vault.reload();
      return result;
    } finally {
      this.preparing.set(false);
    }
  }
  async downloadFile(path: string) {
    const context = this.vault.contextId(),
      account = this.auth.contextId(),
      file = await this.api.file(this.vault.name(), path);
    if (context !== this.vault.contextId() || account !== this.auth.contextId())
      throw Error('Account or vault changed.');
    if (file.bytes.length > 4_000_000)
      throw Error('File downloads here are limited to 4 MB. Use the vault for larger exports.');
    await exportFile(new Blob([file.bytes as BlobPart], { type: file.type }), appFileName(path));
  }
  async mutate(change: AppRecordChange, appRevision: number, dataRevision: number) {
    if (this.preparing() || this.commands.busy()) throw Error('A save is already running.');
    this.preparing.set(true);
    try {
      const context = this.vault.contextId(),
        account = this.auth.contextId();
      const definition = parseAppComposition(this.vault.text('Mindspace.app.json')).actions[
        change.action
      ];
      const sequenced = definition?.kind === 'save-record' && !!definition.steps?.length;
      const result = await this.api.content<{
        kind: string;
        path: string;
        text: string;
        expectedRevision: number;
        operations?: { kind: string; path: string; text: string; expectedRevision: number }[];
      }>(sequenced ? 'apps/actions/prepare' : 'apps/records/prepare', {
        change,
        appRevision,
        dataRevision,
        vault: this.vault.name(),
      });
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('Account or vault changed.');
      const operations = sequenced ? result.operations! : [result];
      if (!operations?.length || operations.some((op) => this.vault.dirty(op.path)))
        throw Error('Resolve affected database drafts before saving.');
      await this.commands.run(operations);
    } finally {
      this.preparing.set(false);
    }
  }
  async authorDefinition(endpoint: 'prepare' | 'promote', body: Record<string, unknown>) {
    if (this.preparing() || this.commands.busy() || this.commands.pending())
      throw Error('Resolve the current command first.');
    this.preparing.set(true);
    const context = this.vault.contextId(),
      account = this.auth.contextId();
    try {
      const result = await this.api.content<{
        operations: { kind: string; path: string; text: string; expectedRevision?: number }[];
      }>('apps/components/' + endpoint, { ...body, vault: this.vault.name() });
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('Account or vault changed.');
      if (!result.operations.length || result.operations.some((op) => this.vault.dirty(op.path)))
        throw Error('Resolve affected app/definition file drafts first.');
      await this.commands.run(result.operations);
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
