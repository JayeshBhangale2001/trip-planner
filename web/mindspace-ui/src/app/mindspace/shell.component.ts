import { FitnessPalComponent } from '../fitness/fitness-pal.component';
import { FITNESS_FILES } from './lib/fitness-pal';
import {AppCompositionComponent} from './app-composition.component';
import {isCompositionSource} from './lib/app-composition';
import { DiaryAppComponent } from './diary-app.component';
import { VaultService } from './vault.service';
import { APP_PATH } from './lib/diary-app';
import { APPS_PATH, resolveActiveApp } from './lib/app-registry';
import { ActivatedRoute, Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { Component, inject } from '@angular/core';
import { MobileShellComponent } from './mobile-shell.component';
import { PlatformService } from './platform.service';
import { WorkspaceComponent } from './workspace.component';

@Component({
  selector: 'app-shell',
  imports: [FitnessPalComponent, AppCompositionComponent, DiaryAppComponent, WorkspaceComponent, MobileShellComponent],
  template: `
    @if (
      vault.ready() &&
      hasFitnessPal() &&
      query().get('builder') !== '1' &&
      !params().get('file')
    ) {
      <app-fitness-pal />
    } @else if (
      vault.ready() &&
      vault.text(activePath()) &&
      query().get('builder') !== '1' &&
      !params().get('file')
    ) {
      @if(isCompositionSource(vault.text(activePath()))){<app-composition />}@else{<app-diary-app />}
    } @else {
      @if (vault.ready() && (hasFitnessPal() || vault.text(activePath()))) {
        <button class="app-return" (click)="openApp()">{{hasFitnessPal() ? 'Return to Fitness Pal' : isCompositionSource(vault.text(activePath())) ? 'Return to app' : 'Return to fitness app'}}</button>
      }
      @if (platform.mobile()) {
        <app-mobile-shell />
      } @else {
        <app-workspace />
      }
    }
  `,
  styles: `
    .app-return {
      position: fixed;
      top: 6px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 100;
      min-height: 36px;
      padding: 6px 12px;
      border: 1px solid #b9d7cb;
      background: #e0eee8;
      color: #152c32;
      border-radius: 10px;
    }
  `,
})
export class ShellComponent {
  protected readonly isCompositionSource=isCompositionSource;
  protected readonly vault = inject(VaultService);
  protected readonly appPath = APP_PATH;
  protected hasFitnessPal() {
    this.vault.texts();
    return !!this.vault.text(FITNESS_FILES.diary);
  }
  protected activePath() {
    this.vault.texts();
    try {
      return resolveActiveApp(this.vault.text(APPS_PATH), this.vault.writable()).path;
    } catch {
      return '';
    }
  }
  protected readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly params = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  protected readonly query = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  protected openApp() {
    if (this.hasFitnessPal()) {
      const target = this.vault.name() ? ['/v', this.vault.name()] : ['/'];
      void this.router.navigate(target, { queryParams: { fp: 'dashboard' } });
      return;
    }
    void this.router.navigate(['/'], { queryParams: { app: 'today' } });
  }
  protected readonly platform = inject(PlatformService);
}
