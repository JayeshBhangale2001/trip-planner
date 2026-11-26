import { AuthService } from './auth.service';
import { VaultSharingComponent } from './vault-sharing.component';
import { Component, DestroyRef, inject, signal, input, output } from '@angular/core';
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
        <app-icon name="vault" />
        <span>{{ vault.displayName() }}</span>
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
  protected readonly componentCatalog = COMPONENT_CATALOG;
