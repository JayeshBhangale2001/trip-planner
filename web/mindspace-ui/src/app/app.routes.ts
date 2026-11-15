import { Routes, UrlMatchResult, UrlSegment } from '@angular/router';

export function vaultMatcher(segments: UrlSegment[]): UrlMatchResult | null {
  if (segments.length < 2 || segments[0].path !== 'v') return null;
  const file = segments.slice(2).map((segment) => segment.path).join('/');
  return {
    consumed: segments,
    posParams: {
      vault: segments[1],
      file: new UrlSegment(file, {})
    }
  };
}

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./mindspace/workspace.component').then(m => m.WorkspaceComponent) },
  { matcher: vaultMatcher, loadComponent: () => import('./mindspace/workspace.component').then(m => m.WorkspaceComponent) },
  { path: '**', redirectTo: '' }
];
