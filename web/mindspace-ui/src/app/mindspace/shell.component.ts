import { Component, inject } from '@angular/core';
import { MobileShellComponent } from './mobile-shell.component';
import { PlatformService } from './platform.service';
import { WorkspaceComponent } from './workspace.component';

@Component({
  selector: 'app-shell',
  imports: [WorkspaceComponent, MobileShellComponent],
  template: `
    @if (platform.mobile()) {
      <app-mobile-shell />
    } @else {
      <app-workspace />
    }
  `
})
export class ShellComponent {
  protected readonly platform = inject(PlatformService);
}
