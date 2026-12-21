import { exportFile } from './lib/file-export';
import { appFileName, type AppFileInfo } from './lib/app-file-policy';
import { expenseStarter, type AppRecordChange } from './lib/app-records';
import { APPS_PATH } from './lib/app-registry';
import { planExploreInstall, planGymInstall, planWalletSmsInstall } from './lib/app-templates';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { VaultService } from './vault.service';
import { VaultApi } from './vault-api';
import { AuthService } from './auth.service';
import { AppCommandService } from './app-command.service';
import { compositionStarter, parseAppComposition } from './lib/app-composition';
import { invokeNativePlugin } from './sms-sync';
import {
  DEFAULT_APP_PAGE_PATH,
  EXPENSES_PAGE_PATH,
  EXPLORE_WORLD_APP_ID,
  EXPLORE_WORLD_PAGE_PATH,
  GYM_PAGE_PATH,
  WALLET_SMS_PAGE_PATH,
  appPageSource,
} from './lib/app-pages';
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
      if (template === 'gym') {
        const wanted = [
          'Fitness/Food diary.database.json',
          'Fitness/Nutrition goals.database.json',
          'Apps/Gym.app.json',
          APPS_PATH,
          'Mindspace.app.json',
        ];
        if (wanted.some((path) => this.vault.dirty(path)))
          throw Error('Resolve drafts before installing an app.');
        const existing = wanted
          .filter((path) => this.vault.filePaths().includes(path))
          .map((path) => ({
            path,
            text: this.vault.text(path),
            revision: this.vault.revision(path),
          }));
        const ops = planGymInstall(existing);
        const allOps = [...ops];
        if (!this.vault.filePaths().includes(GYM_PAGE_PATH))
          allOps.push({ kind: 'create', path: GYM_PAGE_PATH, text: appPageSource('gym') });
        await this.commands.run(allOps);
        const registry = JSON.parse(ops.find((op) => op.path === APPS_PATH)!.text);
        const preserved = existing.some((file) => file.path.endsWith('.database.json'));
        if (preserved)
          this.vault.notice.set('Existing food and goal logs were left unchanged.');
        await this.router.navigate(['/v', this.vault.name(), ...GYM_PAGE_PATH.split('/')], {
          queryParams:
            registry.active === 'gym' ? { screen: 'today', design: null, builder: null } : { builder: '1' },
        });
        return;
      }
      if (template === 'explore') {
        const wanted = [
          'Apps/Explore/Places.database.json',
          'Apps/Explore/Trips.database.json',
          'Components/Explore/Place title.app-component.json',
          'Apps/Explore.app.json',
          APPS_PATH,
          'Mindspace.app.json',
        ];
        if (wanted.some((path) => this.vault.dirty(path)))
          throw Error('Resolve drafts before installing an app.');
        const existing = wanted
          .filter((path) => this.vault.filePaths().includes(path))
          .map((path) => ({
            path,
            text: this.vault.text(path),
            revision: this.vault.revision(path),
          }));
        const ops = planExploreInstall(existing);
        const allOps = [...ops];
        if (!this.vault.filePaths().includes(EXPLORE_WORLD_PAGE_PATH))
          allOps.push({
            kind: 'create',
            path: EXPLORE_WORLD_PAGE_PATH,
            text: appPageSource(EXPLORE_WORLD_APP_ID),
          });
        await this.commands.run(allOps);
        const registry = JSON.parse(ops.find((op) => op.path === APPS_PATH)!.text);
        if (existing.some((file) => file.path.endsWith('.database.json')))
          this.vault.notice.set('Existing Explore databases were left unchanged. Notes were not edited.');
        await this.router.navigate(['/v', this.vault.name(), ...EXPLORE_WORLD_PAGE_PATH.split('/')], {
          queryParams:
            registry.active === 'explore'
              ? { screen: 'map', design: null, builder: null }
              : { builder: '1' },
        });
        return;
      }
      if (template === 'wallet-sms') {
        const wanted = [
          'Wallet SMS/Transactions.database.json',
          'Wallet SMS/AccountMappings.database.json',
          'Wallet SMS/MerchantCategories.database.json',
          'Wallet SMS/Templates.database.json',
          'Wallet SMS/Devices.database.json',
          'Apps/WalletSms.app.json',
          APPS_PATH,
          'Mindspace.app.json',
        ];
        if (wanted.some((path) => this.vault.dirty(path)))
          throw Error('Resolve drafts before installing an app.');
        const existing = wanted
          .filter((path) => this.vault.filePaths().includes(path))
          .map((path) => ({
            path,
            text: this.vault.text(path),
            revision: this.vault.revision(path),
          }));
        const ops = planWalletSmsInstall(existing);
        const allOps = [...ops];
        if (!this.vault.filePaths().includes(WALLET_SMS_PAGE_PATH))
          allOps.push({
            kind: 'create',
            path: WALLET_SMS_PAGE_PATH,
            text: appPageSource('wallet-sms'),
          });
        await this.commands.run(allOps);
        const registry = JSON.parse(ops.find((op) => op.path === APPS_PATH)!.text);
        if (existing.some((file) => file.path.endsWith('.database.json')))
          this.vault.notice.set('Existing Wallet SMS databases were left unchanged.');
        await this.router.navigate(['/v', this.vault.name(), ...WALLET_SMS_PAGE_PATH.split('/')], {
          queryParams:
            registry.active === 'wallet-sms'
              ? { screen: 'review', design: null, builder: null }
              : { builder: '1' },
        });
        return;
      }
      const s = template === 'expenses' ? expenseStarter() : compositionStarter();
      const pagePath = template === 'expenses' ? EXPENSES_PAGE_PATH : DEFAULT_APP_PAGE_PATH;
      const fileOps = s.files.map((f) => ({ kind: 'create', path: f.path, text: f.text }));
      if (!this.vault.filePaths().includes(pagePath))
        fileOps.push({
          kind: 'create',
          path: pagePath,
          text: appPageSource('default'),
        });
      await this.commands.run(fileOps);
      await this.router.navigate(['/v', this.vault.name(), ...pagePath.split('/')], {
        queryParams: { screen: s.app.startScreen, design: '1' },
      });
    } catch (e) {
      this.commands.error.set((e as Error).message);
      throw e;
    }
  }
  async invokeConnector(
    connector: string,
    capability: string,
    payload: Record<string, unknown> = {},
  ): Promise<unknown> {
    const context = this.vault.contextId(),
      account = this.auth.contextId();
    const result = await this.api.invokeConnectorFor(connector, capability, payload);
    if (context !== this.vault.contextId() || account !== this.auth.contextId())
      throw Error('Account or vault changed.');
    if (!result.ok)
      throw Error(result.detail || result.errorCode || `${capability} failed`);
    return result.data ?? result;
  }
  async invokeNative(
    plugin: string,
    method: string,
    payload: Record<string, unknown> = {},
  ): Promise<unknown> {
    const context = this.vault.contextId(),
      account = this.auth.contextId();
    const result = await invokeNativePlugin(plugin, method, payload);
    if (context !== this.vault.contextId() || account !== this.auth.contextId())
      throw Error('Account or vault changed.');
    if (
      result !== null &&
      typeof result === 'object' &&
      'summary' in result &&
      typeof (result as { summary: unknown }).summary === 'string'
    )
      this.vault.notice.set((result as { summary: string }).summary);
    return result;
  }
  async uploadFile(
    action: string,
    property: string,
    appRevision: number,
    file: File,
    appPath = 'Mindspace.app.json',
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
        appPath,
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
  async mutate(
    change: AppRecordChange,
    appRevision: number,
    dataRevision: number,
    appPath = 'Mindspace.app.json',
  ) {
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
        appPath,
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
      }>('apps/components/' + endpoint, {
        ...body,
        appPath: body['appPath'] ?? 'Mindspace.app.json',
        vault: this.vault.name(),
      });
      if (context !== this.vault.contextId() || account !== this.auth.contextId())
        throw Error('Account or vault changed.');
      if (!result.operations.length || result.operations.some((op) => this.vault.dirty(op.path)))
        throw Error('Resolve affected app/definition file drafts first.');
      await this.commands.run(result.operations);
    } finally {
      this.preparing.set(false);
    }
  }
  async publish(source: string, revision: number, appPath = 'Mindspace.app.json') {
    if (this.preparing() || this.commands.busy()) throw Error('A publication is already running.');
    this.preparing.set(true);
    try {
      if (this.vault.dirty(appPath))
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
        appPath,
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
