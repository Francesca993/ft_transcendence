import { Routes } from '@angular/router';
import { Home } from './core/layout/home/home';
import { NotFound } from './core/layout/not-found/not-found';

export const routes: Routes = [
  { path: '', component: Home },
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
