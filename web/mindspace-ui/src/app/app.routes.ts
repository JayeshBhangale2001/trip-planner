import { Routes, UrlMatchResult, UrlSegment } from '@angular/router';
import { parseVaultRoutePaths } from './mindspace/lib/shell-contracts';

export function vaultMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  const route = parseVaultRoutePaths(segments.map((segment) => segment.path));
  if (!route) return null;
  const file = route.file;
  return {
    consumed: segments,
    posParams: {
      vault: segments[1],
      file: new UrlSegment(file, {})
    }
  };
}

export const routes: Routes = [
  { path: 'design/components', loadComponent: () => import('./mindspace/ui/gallery.component').then(m => m.ComponentGalleryComponent) },
  { path: 'connect/chatgpt', loadComponent: () => import('./mindspace/chatgpt-connection.component').then(m => m.ChatgptConnectionComponent) },
  { path: 'settings/connections', loadComponent: () => import('./mindspace/chatgpt-connection.component').then(m => m.ChatgptConnectionComponent) },
  { path: '', pathMatch: 'full', loadComponent: () => import('./mindspace/shell.component').then(m => m.ShellComponent) },
  { matcher: vaultMatcher, loadComponent: () => import('./mindspace/shell.component').then(m => m.ShellComponent) },
  { path: '**', redirectTo: '' }
];
