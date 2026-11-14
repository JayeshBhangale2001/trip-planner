import { CanActivateFn, Router, Routes } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from './core/auth.service';

const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.token() ? true : inject(Router).createUrlTree(['/login']);
};

const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.token() ? inject(Router).createUrlTree(['/trips']) : true;
};

export const routes: Routes = [
  { path: '', pathMatch: 'full', loadComponent: () => import('./mosaic/workspace.component').then(m => m.WorkspaceComponent) },
  { path: 'login', canActivate: [guestGuard], loadComponent: () => import('./pages/login.component').then(m => m.LoginComponent) },
  { path: 'trips', canActivate: [authGuard], loadComponent: () => import('./pages/trip-list.component').then(m => m.TripListComponent) },
  { path: 'trips/:id', canActivate: [authGuard], loadComponent: () => import('./pages/trip-detail.component').then(m => m.TripDetailComponent) },
  { path: 'tokens', canActivate: [authGuard], loadComponent: () => import('./pages/tokens.component').then(m => m.TokensComponent) },
  { path: '**', redirectTo: '' }
];
