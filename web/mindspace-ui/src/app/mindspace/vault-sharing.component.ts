import { Component, effect, inject, input, output, signal } from '@angular/core';
import { VaultService } from './vault.service';
import { type VaultShares } from './vault-api';

@Component({
  selector: 'app-vault-sharing',
  template: `
    @if (managedVault(); as name) {
      <section class="vault-sharing" aria-label="Vault access">
        <h3>Vault access</h3>
        <form (submit)="invite(name, $event)">
          <label>Recipient email <input type="email" name="email" autocomplete="off" required /></label>
          <label>Access
            <select name="role">
              <option value="viewer">Can view</option>
              <option value="editor">Can edit</option>
            </select>
          </label>
          <button type="submit" [disabled]="busy()">Create invitation</button>
        </form>
        @if (invitation(); as code) {
          <label>Invitation code <input readonly aria-label="Invitation code" [value]="code" /></label>
          <button type="button" (click)="copy(code)">Copy code</button>
          <small>Share this code with the recipient. It expires in seven days.</small>
        }
        @if (shares(); as list) {
          <ul>
            @for (member of list.members; track member.subject) {
              <li><span>{{ member.email }} · {{ member.role }}</span>
                <button type="button" [disabled]="busy()" (click)="revoke(name, 'members', member.subject)">Remove access</button>
              </li>
            }
            @for (entry of list.invitations; track entry.id) {
              <li><span>{{ entry.email }} · invitation pending</span>
                <button type="button" [disabled]="busy()" (click)="revoke(name, 'invites', entry.id)">Cancel invitation</button>
              </li>
            }
          </ul>
        }
      </section>
    }
    <form class="vault-invite-accept" (submit)="accept($event)">
      <label>Invitation code <input name="code" autocomplete="off" required /></label>
      <button type="submit" [disabled]="busy()">Join shared vault</button>
    </form>
    @if (message()) { <p role="status">{{ message() }}</p> }
    @if (error()) { <p role="alert">{{ error() }}</p> }
  `
})
export class VaultSharingComponent {
  readonly managedVault = input('');
  readonly joined = output<string>();

  private readonly vault = inject(VaultService);
  protected readonly shares = signal<VaultShares | null>(null);
  protected readonly invitation = signal('');
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      const name = this.managedVault();
      this.shares.set(null);
      this.invitation.set('');
      this.error.set('');
      this.message.set('');
      if (name) void this.load(name);
    });
  }

  protected async invite(name: string, event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement)) return;
    const data = new FormData(event.target);
    const email = String(data.get('email') ?? '');
    const role = data.get('role') === 'editor' ? 'editor' : 'viewer';
    await this.run(async () => {
      const result = await this.vault.inviteToVault(name, email, role);
      if (this.managedVault() === name) this.invitation.set(result.code);
      await this.load(name);
    });
  }

  protected async accept(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (!(event.target instanceof HTMLFormElement)) return;
    const code = String(new FormData(event.target).get('code') ?? '').trim();
    await this.run(async () => this.joined.emit(await this.vault.acceptVaultInvite(code)));
  }

  protected async revoke(name: string, kind: 'invites' | 'members', id: string): Promise<void> {
    await this.run(async () => {
      await this.vault.revokeVaultShare(name, kind, id);
      if (kind === 'invites') this.invitation.set('');
      await this.load(name);
    });
  }

  protected async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.message.set('Invitation code copied.');
    } catch {
      this.message.set('Select the invitation code to copy it.');
    }
  }

  private async load(name: string): Promise<void> {
    try {
      const value = await this.vault.listShares(name);
      if (this.managedVault() === name) this.shares.set(value);
    } catch (error) {
      if (this.managedVault() === name) this.error.set(error instanceof Error ? error.message : 'Could not load vault access.');
    }
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'The sharing request failed.');
    } finally {
      this.busy.set(false);
    }
  }
}
