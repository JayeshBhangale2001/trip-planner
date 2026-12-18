import { AuthService } from './auth.service';
import { VaultSharingComponent } from './vault-sharing.component';
import { Component, DestroyRef, effect, inject, signal, input, output } from '@angular/core';
import { Router } from '@angular/router';
import { IconComponent } from './icon.component';
import { prepareUpload, type LocalFile } from './lib/upload';
import { VaultService } from './vault.service';
import { acceptContainmentMessage, containmentFrameHtml } from './lib/component-containment';
import { COMPONENT_CATALOG } from './lib/component-template';
import { VaultApi } from './vault-api';

@Component({
  selector: 'app-vault-switcher',
  imports: [IconComponent, VaultSharingComponent],
  template: `
    <div class="vault-switch">
      @if (menu()) {
        <div class="vault-menu" data-testid="vault-menu">
          @for (item of vault.vaults(); track item.id) {
            <button type="button" [class.active]="item.name === vault.name()" (click)="open(item.name)">{{ item.displayName || item.name }}</button>
          }
          <button type="button" data-testid="manage-vaults" (click)="openManage()">Manage vaults</button>
        </div>
      }
      @if (managerOnly()) { <button type="button" (click)="openManage()">Manage workspaces</button> }
      @else { <button type="button" class="vault-current" data-testid="vault-switcher" (click)="toggle()">
        <span class="vault-mark" aria-hidden="true">M</span>
        <span class="vault-label"><strong>Mindspace</strong><small>{{ vault.displayName() }}</small></span>
        <app-icon name="chevrons" />
      </button>
      }
    </div>
    @if (manage()) {
      <div class="palette-backdrop" (click)="manage.set(false)"></div>
      <div class="palette vault-manager" role="dialog" aria-label="Manage vaults" data-testid="manage-vaults-dialog">
        <header class="side-head"><strong>Manage vaults</strong></header>
        <div class="settings-body">
          <ul class="vault-list">
            @for (item of vault.vaults(); track item.id) {
              <li>
                <button type="button" (click)="open(item.name)">{{ item.displayName || item.name }}</button>
                <small>{{ item.files }} files @if (item.role && auth.account()) { · {{ item.role }} }</small>
                @if (auth.account() && item.role === 'owner') {
                  <button type="button" (click)="sharing.set(item.name)">Share</button>
                }
                @if (!item.role || item.role === 'owner') {
                  @if (renaming() === item.name) {
                    <form (submit)="rename(item.name, $event)">
                      <input name="name" [value]="item.displayName || item.name" required />
                      <button type="submit" class="btn">Save</button>
                    </form>
                  } @else {
                    <button type="button" (click)="renaming.set(item.name)">Rename</button>
                  }
                  @if (confirming() === item.name) {
                    <button type="button" class="danger" [attr.data-testid]="'delete-' + item.name" (click)="remove(item.name)">Delete {{ item.displayName || item.name }} permanently</button>
                  } @else {
                    <button type="button" (click)="confirming.set(item.name)">Delete</button>
                  }
                }
                <button type="button" (click)="download(item.name)">Export zip</button>
              </li>
            }
          </ul>
          @if (auth.account()) {
            <app-vault-sharing [managedVault]="sharing()" (joined)="open($event)" />
          }
          @if (auth.account()) {
            <details data-testid="connector-credential">
              <summary>Connectors</summary>
              <p>The mock connector (contract v1) stores one personal secret. It is not shown again, exported, or sent anywhere. Its external-effect action needs your explicit authorization first; even then the mock sends nothing outside this server.</p>
              <form (submit)="saveConnector($event)">
                <label>Mock secret<input type="password" name="secret" autocomplete="off" data-testid="connector-secret" aria-label="Mock secret" /></label>
                <button type="submit">Save mock credential</button>
              </form>
              <button type="button" (click)="tryConnector()">Try mock connector</button>
              <button type="button" (click)="grantConnector()">Authorize mock send-test</button>
              <button type="button" (click)="tryMockSendTest()">Try mock send-test</button>
              <button type="button" (click)="revokeConnector()">Revoke mock send-test</button>
              <button type="button" (click)="disconnectConnector()">Disconnect mock connector</button>
              <p role="status" data-testid="connector-status">{{ connectorStatus() || 'No connector checked yet.' }}</p>
            </details>
          }
          <details data-testid="component-catalog">
            <summary>Built-in components</summary>
            <p>Reusable JSX components use these tags. Full React JavaScript is a later runtime step.</p>
            <ul aria-label="Built-in components">
              @for (item of componentCatalog; track item.tag) {
                <li><strong>{{ item.tag }}</strong> {{ item.role }}. {{ item.notes }}</li>
              }
            </ul>
          </details>
          <details data-testid="component-containment" (toggle)="loadContainment($event)">
            <summary>Component containment</summary>
            <p>Full React JavaScript remains gated. This probe uses an opaque frame and checks the message source.</p>
            <iframe data-testid="containment-frame" title="Component containment probe" sandbox="allow-scripts"></iframe>
            <p role="status">{{ containmentStatus() || 'The probe has not reported.' }}</p>
            <button type="button" (click)="stopContainment()">Remove frame</button>
          </details>
          <details data-testid="calculation-preview">
            <summary>Calculation preview</summary>
            <p>Formulas stay the default. This preview uses the isolated runtime and does not save a result.</p>
            <form (submit)="previewCalculation($event)">
              <label>Source<textarea name="source" required data-testid="calculation-source" aria-label="Calculation source">return input.nights + 1;</textarea></label>
              <label>Inputs<input name="inputs" data-testid="calculation-inputs" value='{"nights":3}' aria-label="Calculation inputs" /></label>
              <label>Input names<input name="names" value="nights" aria-label="Declared input names" /></label>
              <button type="submit">Preview calculation</button>
              <button type="button" (click)="cancelCalculation()">Cancel preview</button>
            </form>
            <p role="status">{{ calculationStatus() || 'No preview yet.' }}</p>
            @if (calculationError()) { <p role="alert">{{ calculationError() }}</p> }
          </details>
          <details data-testid="js-prototype" (toggle)="loadPrototype($event)">
            <summary>JavaScript prototype</summary>
            <p>Author scripts are not accepted. Formulas stay the calculation language.</p>
            <p role="status">{{ prototypeStatus() || 'The prototype has not been run.' }}</p>
            <ul aria-label="Prototype fixtures">
              @for (item of prototypeFixtures(); track item.name) {
                <li>{{ item.name }} {{ item.kind }}</li>
              }
            </ul>
            <p>{{ clientKill() }}</p>
          </details>
          <details data-testid="vault-commands" (toggle)="loadCommands($event)">
            <summary>Commands and trash</summary>
            <p role="status">{{ commandStatus() || 'Command receipts have not been loaded.' }}</p>
            @if (commandError()) { <p role="alert">{{ commandError() }}</p> }
            <ul aria-label="Recent commands">
              @for (item of commands(); track item.key) {
                <li>{{ item.key }}@if (item.files?.length) { · {{ item.files[0].path }} }</li>
              }
            </ul>
            <ul aria-label="Trashed files">
              @for (item of trash(); track item.path) {
                <li>
                  {{ item.originalPath }}
                  <button type="button" (click)="restore(item)">Restore</button>
                </li>
              }
            </ul>
            <form (submit)="runCommand($event)">
              <label>Idempotency key<input name="key" required minlength="8" data-testid="command-key" /></label>
              <button type="submit">Run command</button>
            </form>
          </details>
          <details data-testid="vault-index" (toggle)="loadIndex($event)">
            <summary>Vault index</summary>
            <p role="status">{{ indexStatus() || 'Index status has not been loaded.' }}</p>
            @if (indexError()) { <p role="alert">{{ indexError() }}</p> }
            <button type="button" (click)="rebuildIndex()">Rebuild index</button>
            <button type="button" (click)="recoverIndex()">Recover index</button>
            @if (indexIssues().length) {
              <ul aria-label="Index diagnostics">
                @for (item of indexIssues(); track item) { <li>{{ item }}</li> }
              </ul>
            }
          </details>
          <form class="create-vault" (submit)="create($event)">
            <label>New vault<input name="name" required placeholder="Vault name" data-testid="new-vault-name" /></label>
            <label>Start
              <select name="template" data-testid="new-vault-template">
                <option value="empty">Empty</option>
                <option value="welcome">Welcome notes</option>
                <option value="folder">Uploaded folder</option>
              </select>
            </label>
            <button type="submit" class="btn primary" data-testid="create-vault">Create</button>
          </form>
          <input #createFolder type="file" multiple hidden webkitdirectory (change)="createFromFolder($event)" />
        </div>
      </div>
    }
  `
})
export class VaultSwitcherComponent {
  readonly managerOnly = input(false);
  readonly manageTick = input(0);
  readonly menuTick = input(0);
  readonly opened = output<string>();
  protected readonly vault = inject(VaultService);
  private readonly api = new VaultApi(inject(AuthService));
  protected readonly connectorStatus = signal('');
  protected readonly componentCatalog = COMPONENT_CATALOG;
  protected readonly containmentStatus = signal('');
  private containmentFrame?: HTMLIFrameElement;
  private containmentListener?: (event: MessageEvent) => void;
  private containmentBound = false;
  protected readonly calculationStatus = signal('');
  protected readonly calculationError = signal('');
  private calculationAbort?: AbortController;
  protected readonly prototypeStatus = signal('');
  protected readonly prototypeFixtures = signal<{ name: string; kind: string }[]>([]);
  protected readonly clientKill = signal('');
  protected readonly commandStatus = signal('');
  protected readonly commandError = signal('');
  protected readonly commands = signal<{ key: string; files?: { path: string }[] }[]>([]);
  protected readonly trash = signal<{ path: string; originalPath: string; revision: number; publicId?: string }[]>([]);
  protected readonly indexStatus = signal('');
  protected readonly indexError = signal('');
  protected readonly indexIssues = signal<string[]>([]);
  protected readonly auth = inject(AuthService);
  protected readonly sharing = signal('');
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private folderPicker?: HTMLInputElement;
  private pendingName = '';
  protected readonly menu = signal(false);
  protected readonly manage = signal(false);
  protected readonly renaming = signal('');
  protected readonly confirming = signal('');

  constructor() {
    effect(() => {
      const tick = this.manageTick();
      if (tick > 0) void this.openManage();
    });
    effect(() => {
      const tick = this.menuTick();
      if (tick > 0) void this.toggle();
    });
  }

  protected async toggle(): Promise<void> {
    if (!this.menu()) await this.vault.refreshVaults();
    this.menu.update((open) => !open);
  }

  protected async openManage(): Promise<void> {
    this.menu.set(false);
    this.sharing.set('');
    await this.vault.refreshVaults();
    this.manage.set(true);
  }

  protected async open(name: string): Promise<void> {
    this.menu.set(false);
    this.manage.set(false);
    await this.vault.openServer(name);
    if (this.vault.name() !== name) return;
    await this.router.navigate(['/v', name]);
    if (!this.destroyRef.destroyed) this.opened.emit(name);
  }

  protected async rename(from: string, event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const to = String(new FormData(form).get('name') ?? '').trim();
    if (!to || to === from) {
      this.renaming.set('');
      return;
    }
    await this.vault.renameVault(from, to);
    this.renaming.set('');
    if (this.vault.name() === to) await this.router.navigate(['/v', to]);
  }

  protected async remove(name: string): Promise<void> {
    const current = this.vault.name() === name;
    await this.vault.deleteVault(name);
    this.confirming.set('');
    if (!current) return;
    const next = this.vault.vaults()[0]?.name;
    if (next) await this.open(next);
    else {
      this.manage.set(false);
      await this.router.navigateByUrl('/');
    }
  }

  protected async saveConnector(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const secret = String(new FormData(form).get('secret') ?? '');
    try {
      await this.api.saveConnector(secret);
      form.reset();
      this.connectorStatus.set('Mock connector saved');
    } catch (e) {
      this.connectorStatus.set((e as Error).message);
    }
  }
  protected async tryConnector(): Promise<void> {
    try {
      const result = await this.api.invokeConnector();
      this.connectorStatus.set(result.detail + ' Length ' + result.secretLength + '.');
    } catch (e) {
      this.connectorStatus.set((e as Error).message);
    }
  }
  protected async grantConnector(): Promise<void> {
    try {
      await this.api.grantConnector('send-test');
      this.connectorStatus.set('Mock send-test authorized');
    } catch (e) {
      this.connectorStatus.set((e as Error).message);
    }
  }
  protected async tryMockSendTest(): Promise<void> {
    try {
      const result = await this.api.invokeConnector('send-test');
      this.connectorStatus.set(result.ok ? result.detail : result.detail + ' (' + (result.errorCode ?? 'failed') + ')');
    } catch (e) {
      this.connectorStatus.set((e as Error).message);
    }
  }
  protected async revokeConnector(): Promise<void> {
    try {
      await this.api.revokeConnector('send-test');
      this.connectorStatus.set('Mock send-test authorization revoked');
    } catch (e) {
      this.connectorStatus.set((e as Error).message);
    }
  }
  protected async disconnectConnector(): Promise<void> {
    try {
      await this.api.disconnectConnector();
      this.connectorStatus.set('Mock connector disconnected');
    } catch (e) {
      this.connectorStatus.set((e as Error).message);
    }
  }
  protected loadContainment(event: Event): void {
    const details = event.currentTarget;
    if (!(details instanceof HTMLDetailsElement) || !details.open) return;
    const frame = details.querySelector('iframe');
    if (!(frame instanceof HTMLIFrameElement)) return;
    localStorage.setItem('mindspace-token', 'secret-token');
    this.containmentFrame = frame;
    if (!this.containmentBound) {
      this.containmentListener = (message) => {
        const accepted = acceptContainmentMessage(message, this.containmentFrame?.contentWindow ?? null);
        if (!accepted) return;
        this.containmentStatus.set(accepted.token === 'secret-token' ? 'Token visible' : 'Token hidden');
      };
      window.addEventListener('message', this.containmentListener);
      this.destroyRef.onDestroy(() => {
        if (this.containmentListener) window.removeEventListener('message', this.containmentListener);
      });
      this.containmentBound = true;
    }
    frame.srcdoc = containmentFrameHtml();
  }

  protected stopContainment(): void {
    if (this.containmentFrame) this.containmentFrame.srcdoc = '';
    this.containmentStatus.set('Frame removed');
  }

  protected cancelCalculation(): void {
    this.calculationAbort?.abort();
    this.calculationStatus.set('Preview cancelled');
  }

  protected async previewCalculation(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const data = new FormData(form);
    this.calculationAbort?.abort();
    this.calculationAbort = new AbortController();
    this.calculationError.set('');
    this.calculationStatus.set('Previewing.');
    try {
      const result = await this.api.previewCalculation(this.vault.name(), {
        source: String(data.get('source') ?? ''),
        inputsJson: String(data.get('inputs') ?? '{}'),
        inputNames: String(data.get('names') ?? ''),
        clock: '2026-01-01T00:00:00.000Z',
        seed: 1
      }, this.calculationAbort.signal);
      this.calculationStatus.set(result.ok ? `${result.value} · ${result.runtime}` : `${result.kind}: ${result.detail ?? ''}`);
    } catch (e) {
      if ((e as Error).name === 'AbortError') this.calculationStatus.set('Preview cancelled');
      else this.calculationError.set((e as Error).message);
    }
  }

  protected async loadPrototype(event: Event): Promise<void> {
    const details = event.currentTarget;
    if (!(details instanceof HTMLDetailsElement) || !details.open) return;
    this.prototypeStatus.set('Running the fixed fixtures.');
    try {
      const [report, killed] = await Promise.all([this.api.jsPrototype(this.vault.name()), this.killClientLoop()]);
      this.prototypeFixtures.set(report.fixtures);
      this.clientKill.set(killed ? 'Client loop terminated' : 'Client loop finished');
      this.prototypeStatus.set(report.contained ? 'Contained' : 'Not contained');
    } catch (e) {
      this.prototypeStatus.set((e as Error).message);
    }
  }

  private killClientLoop(): Promise<boolean> {
    const worker = new Worker(URL.createObjectURL(new Blob(['self.onmessage=function(){while(true){}}'], { type: 'application/javascript' })));
    return new Promise((resolve) => {
      const timer = setTimeout(() => { worker.terminate(); resolve(true); }, 200);
      worker.onmessage = () => { clearTimeout(timer); worker.terminate(); resolve(false); };
      worker.onerror = () => { clearTimeout(timer); worker.terminate(); resolve(true); };
      worker.postMessage('start');
    });
  }

  protected async loadCommands(event: Event): Promise<void> {
    const details = event.currentTarget;
    if (!(details instanceof HTMLDetailsElement) || !details.open) return;
    await this.refreshCommands();
  }

  protected async restore(item: { originalPath: string; revision: number; publicId?: string }): Promise<void> {
    this.commandError.set('');
    const suffix = (item.publicId ?? `file${item.revision}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
    try {
      await this.api.submitCommand(this.vault.name(), `restore-${suffix}`, [
        { kind: 'restore', path: item.originalPath, expectedRevision: item.revision }
      ]);
      this.commandStatus.set(`Restored ${item.originalPath}`);
      await this.refreshCommands();
    } catch (e) {
      this.commandError.set((e as Error).message);
    }
  }

  protected async runCommand(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const key = String(new FormData(form).get('key') ?? '').trim();
    this.commandError.set('');
    try {
      await this.api.submitCommand(this.vault.name(), key, [{ kind: 'create', path: 'Commands/Check.md', text: key }]);
      this.commandStatus.set(`Recorded ${key}`);
      await this.refreshCommands();
    } catch (e) {
      this.commandError.set((e as Error).message);
    }
  }

  private async refreshCommands(): Promise<void> {
    this.commandError.set('');
    try {
      const [receipts, trashed] = await Promise.all([this.api.commands(this.vault.name()), this.api.trash(this.vault.name())]);
      this.commands.set(receipts);
      this.trash.set(trashed);
      this.commandStatus.set(`${receipts.length} receipts · ${trashed.length} in trash`);
    } catch (e) {
      this.commandError.set((e as Error).message);
    }
  }

  protected async loadIndex(event: Event): Promise<void> {
    const details = event.currentTarget;
    if (!(details instanceof HTMLDetailsElement) || !details.open) return;
    await this.refreshIndex();
  }

  protected async rebuildIndex(): Promise<void> {
    await this.mutateIndex('rebuild');
  }

  protected async recoverIndex(): Promise<void> {
    await this.mutateIndex('recover');
  }

  private async mutateIndex(action: 'rebuild' | 'recover'): Promise<void> {
    this.indexError.set('');
    try {
      const body = await this.api.indexAction(this.vault.name(), action);
      this.applyIndex(body);
    } catch (e) {
      this.indexError.set((e as Error).message);
    }
  }

  private async refreshIndex(): Promise<void> {
    this.indexError.set('');
    try {
      this.applyIndex(await this.api.indexStatus(this.vault.name()));
    } catch (e) {
      this.indexError.set((e as Error).message);
    }
  }

  private applyIndex(body: { state?: string; files?: number; stale?: boolean; issues?: string[] }): void {
    const state = body.state ?? 'unknown';
    this.indexStatus.set(state + ' · ' + (body.files ?? 0) + ' files' + (body.stale ? ' · stale' : ''));
    this.indexIssues.set(body.issues ?? []);
  }

  protected async download(name: string): Promise<void> {
    const blob = await this.vault.exportZip(name);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${name}.zip`;
    link.click();
    URL.revokeObjectURL(url);
  }

  protected async create(event: Event): Promise<void> {
    event.preventDefault();
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const data = new FormData(form);
    const name = String(data.get('name') ?? '').trim();
    const template = String(data.get('template') ?? 'empty');
    if (!name) return;
    if (template === 'folder') {
      this.pendingName = name;
      const input = form.parentElement?.querySelector('input[type="file"]');
      if (input instanceof HTMLInputElement) {
        this.folderPicker = input;
        input.click();
      }
      return;
    }
    const key = await this.vault.createVault(name, template === 'welcome' ? 'welcome' : 'empty');
    form.reset();
    await this.open(key);
  }

  protected async createFromFolder(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.length || !this.pendingName) return;
    const picked = [...input.files];
    input.value = '';
    const name = this.pendingName;
    this.pendingName = '';
    const files: LocalFile[] = [];
    for (const file of picked) {
      const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      files.push({ path, bytes: new Uint8Array(await file.arrayBuffer()) });
    }
    const key = await this.vault.createVault(name, 'empty');
    await this.vault.openServer(key);
    const prepared = prepareUpload(files, false);
    if (prepared.kept.length) {
      await this.vault.uploadLocalFiles(prepared.kept, { folder: '', includeHidden: false, conflict: 'overwrite' });
    }
    await this.router.navigate(['/v', key]);
    if (!this.destroyRef.destroyed) this.opened.emit(key);
    this.manage.set(false);
  }
}
