import { Component, inject, signal, input, output } from '@angular/core';
import { Router } from '@angular/router';
import { IconComponent } from './icon.component';
import { prepareUpload, type LocalFile } from './lib/upload';
import { VaultService } from './vault.service';

@Component({
  selector: 'app-vault-switcher',
  imports: [IconComponent],
  template: `
    <div class="vault-switch">
      @if (menu()) {
        <div class="vault-menu" data-testid="vault-menu">
          @for (item of vault.vaults(); track item.id) {
            <button type="button" [class.active]="item.name === vault.name()" (click)="open(item.name)">{{ item.name }}</button>
          }
          <button type="button" data-testid="manage-vaults" (click)="openManage()">Manage vaults</button>
        </div>
      }
      @if (managerOnly()) { <button type="button" (click)="openManage()">Manage workspaces</button> }
      @else { <button type="button" class="vault-current" data-testid="vault-switcher" (click)="toggle()">
        <app-icon name="vault" />
        <span>{{ vault.name() }}</span>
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
                <button type="button" (click)="open(item.name)">{{ item.name }}</button>
                <small>{{ item.files }} files</small>
                @if (renaming() === item.name) {
                  <form (submit)="rename(item.name, $event)">
                    <input name="name" [value]="item.name" required />
                    <button type="submit" class="btn">Save</button>
                  </form>
                } @else {
                  <button type="button" (click)="renaming.set(item.name)">Rename</button>
                }
                <button type="button" (click)="download(item.name)">Export zip</button>
                @if (confirming() === item.name) {
                  <button type="button" class="danger" [attr.data-testid]="'delete-' + item.name" (click)="remove(item.name)">Delete {{ item.name }} permanently</button>
                } @else {
                  <button type="button" (click)="confirming.set(item.name)">Delete</button>
                }
              </li>
            }
          </ul>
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
  readonly opened = output<string>();
  protected readonly vault = inject(VaultService);
  private readonly router = inject(Router);
  private folderPicker?: HTMLInputElement;
  private pendingName = '';
  protected readonly menu = signal(false);
  protected readonly manage = signal(false);
  protected readonly renaming = signal('');
  protected readonly confirming = signal('');

  protected async toggle(): Promise<void> {
    if (!this.menu()) await this.vault.refreshVaults();
    this.menu.update((open) => !open);
  }

  protected async openManage(): Promise<void> {
    this.menu.set(false);
    await this.vault.refreshVaults();
    this.manage.set(true);
  }

  protected async open(name: string): Promise<void> {
    this.menu.set(false);
    this.manage.set(false);
    await this.vault.openServer(name);
    if (this.vault.name() !== name) return;
    await this.router.navigate(['/v', name]);
    this.opened.emit(name);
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
    await this.vault.createVault(name, template === 'welcome' ? 'welcome' : 'empty');
    form.reset();
    await this.open(name);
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
    await this.vault.createVault(name, 'empty');
    await this.vault.openServer(name);
    const prepared = prepareUpload(files, false);
    if (prepared.kept.length) {
      await this.vault.uploadLocalFiles(prepared.kept, { folder: '', includeHidden: false, conflict: 'overwrite' });
    }
    await this.router.navigate(['/v', name]);
    this.opened.emit(name);
    this.manage.set(false);
  }
}
