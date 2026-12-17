import { Component, inject } from '@angular/core';
import { MobileShellComponent } from './mobile-shell.component';
import { PlatformService } from './platform.service';
import { WorkspaceComponent } from './workspace.component';

/**
 * Root route host. Apps live on app *pages* inside the workspace/mobile
 * shell (NOTION-UI N6); the shell itself never takes over the route, and
 * opening the vault root opens Home.
 */
@Component({
  selector: 'app-shell',
  imports: [WorkspaceComponent, MobileShellComponent],
  template: `
    @if (platform.mobile()) {
      <app-mobile-shell />
    } @else {
      <app-workspace />
    }
  `,
})
export class ShellComponent {
  protected readonly platform = inject(PlatformService);
}
