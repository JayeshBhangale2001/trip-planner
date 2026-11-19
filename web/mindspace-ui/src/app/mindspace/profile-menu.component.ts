import { Component, DestroyRef, ElementRef, HostListener, inject, input, output, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { IconComponent } from './icon.component';
import { VaultService } from './vault.service';

@Component({
  selector: 'app-profile-menu',
  imports: [IconComponent],
  host: { '(pointerdown)': '$event.stopPropagation()' },
  template: `
    <div (keydown.escape)="dismissFromKeyboard($event)">
      <button #trigger type="button" class="profile-trigger" [class.touch]="mobile()" aria-label="Profile" title="Profile"
        [attr.aria-expanded]="open()" [attr.aria-controls]="open() ? 'profile-panel' : null" (click)="toggle()">
        <app-icon name="profile" />
      </button>
      @if (open()) {
        <div id="profile-panel" class="profile-panel">
          <p>{{ auth.account() ? 'Mindspace account' : 'Server token' }}</p>
          @if (auth.account()) { <button type="button" [disabled]="busy()" (click)="openConnections()">Connected apps</button> }
          <button type="button" [disabled]="busy()" (click)="signOut()">
            <app-icon name="logout" />
            {{ busy() ? 'Signing out…' : 'Sign out' }}
          </button>
          @if (error()) { <p class="profile-error" role="alert">{{ error() }}</p> }
        </div>
      }
    </div>
  `,
  styles: `
    :host { position: relative; display: grid; place-items: center; flex: 0 0 auto; }
    button { color: var(--ink); cursor: pointer; border: 0; background: transparent; }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .profile-trigger { display: grid; place-items: center; width: 38px; height: 32px; padding: 0; border-radius: 8px; }
    .profile-trigger.touch { width: 48px; height: 48px; }
    .profile-trigger:hover, .profile-trigger[aria-expanded="true"], .profile-panel button:hover { background: var(--hover); }
    .profile-panel {
      position: absolute;
      z-index: 12;
      inset-inline-end: 0;
      inset-block-start: calc(100% + 4px);
      width: 12rem;
      max-width: calc(100vw - 24px);
      padding: 6px;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 10px;
      box-shadow: var(--shadow);
    }
    .profile-panel p { margin: 0; padding: 7px 9px; color: var(--muted); font-size: 0.8rem; }
    .profile-panel a { display:block; padding:9px; color:var(--ink); text-decoration:none; border-radius:6px; }
    .profile-panel button {
      display: flex; align-items: center; gap: 8px; width: 100%; min-height: 36px;
      padding: 6px 9px; text-align: start; border-radius: 6px;
    }
    .profile-panel button:disabled { cursor: wait; }
    .profile-panel .profile-error { color: var(--ink); }
  `
})
export class ProfileMenuComponent {
  readonly mobile = input(false);
  readonly signedOut = output<void>();
  readonly beforeNavigation = output<void>();
  private readonly router = inject(Router);
  protected readonly auth = inject(AuthService);
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly vault = inject(VaultService);
  private readonly destroyRef = inject(DestroyRef);

  @HostListener('document:click', ['$event'])
  protected dismissOutside(event: MouseEvent): void {
    if (event.target instanceof Node && !this.host.nativeElement.contains(event.target)) this.open.set(false);
  }

  protected toggle(): void {
    this.open.update(open => !open);
  }

  protected dismissFromKeyboard(event: Event): void {
    if (!this.open()) return;
    event.stopPropagation();
    this.open.set(false);
    this.trigger().nativeElement.focus();
  }

  protected async openConnections(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true); this.error.set('');
    try {
      this.beforeNavigation.emit();
      await this.vault.prepareNavigation();
      await this.router.navigateByUrl('/settings/connections');
    } catch (error) { this.error.set(error instanceof Error ? error.message : 'Could not open connected apps.'); }
    finally { this.busy.set(false); }
  }

  protected async signOut(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.vault.signOut();
      if (!this.destroyRef.destroyed) this.signedOut.emit();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Could not sign out.');
    } finally {
      this.busy.set(false);
    }
  }
}
