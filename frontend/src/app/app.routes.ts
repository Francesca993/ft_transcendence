import { Routes } from '@angular/router';
import { Home } from './core/layout/home/home';
import { NotFound } from './core/layout/not-found/not-found';
import { guestGuard } from './core/auth/guest.guard';

export const routes: Routes = [
  { path: '', component: Home },
  {
    path: 'register',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/register/register').then((m) => m.Register),
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login/login').then((m) => m.Login),
  },
  {
    path: 'auth/callback',
    loadComponent: () =>
      import('./features/auth/oauth-callback/oauth-callback').then((m) => m.OAuthCallback),
  },
  {
    path: 'privacy',
    loadComponent: () => import('./features/legal/privacy/privacy').then((m) => m.Privacy),
  },
  {
    path: 'terms',
    loadComponent: () => import('./features/legal/terms/terms').then((m) => m.Terms),
  },
  { path: '**', component: NotFound },
];
