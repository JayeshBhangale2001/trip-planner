import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./mosaic/workspace.component').then(m => m.WorkspaceComponent) },
  { path: '**', redirectTo: '' }
];
