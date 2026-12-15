import { Routes } from '@angular/router';
import { Home } from './core/layout/home/home';
import { NotFound } from './core/layout/not-found/not-found';
import { guestGuard } from './core/auth/guest.guard';
import { authGuard } from './core/auth/auth.guard';
import { oauthLinkGuard } from './core/auth/oauth-link.guard';
import { adminGuard } from './core/auth/admin.guard';

export const routes: Routes = [
  { path: '', component: Home, canActivate: [oauthLinkGuard] },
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
    path: 'friends',
    canActivate: [authGuard],
    loadComponent: () => import('./features/friends/friends').then((m) => m.Friends),
  },
  {
    path: 'friends/:friendId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/friends/friend-profile/friend-profile').then((m) => m.FriendProfile),
  },
  {
    path: 'profile',
    canActivate: [authGuard],
    loadComponent: () => import('./features/profile/profile').then((m) => m.Profile),
  },
  {
    path: 'organizations',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/organizations/organization-list/organization-list').then(
        (m) => m.OrganizationList,
      ),
  },
  {
    path: 'organizations/:orgId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/organizations/organization-detail/organization-detail').then(
        (m) => m.OrganizationDetail,
      ),
  },
  {
    path: 'organizations/:orgId/analytics',
    canActivate: [authGuard],
    loadComponent: () => import('./features/analytics/analytics').then((m) => m.Analytics),
  },
  {
    path: 'organizations/:orgId/projects/:projectId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/projects/project-detail/project-detail').then((m) => m.ProjectDetail),
  },
  {
    path: 'organizations/:orgId/projects/:projectId/tasks/:taskId',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/board/task-detail/task-detail').then((m) => m.TaskDetail),
  },
  {
    path: 'search',
    canActivate: [authGuard],
    loadComponent: () => import('./features/search/search').then((m) => m.Search),
  },
  {
    path: 'data-tools',
    canActivate: [authGuard],
    loadComponent: () => import('./features/data-tools/data-tools').then((m) => m.DataTools),
  },
  {
    path: 'privacy',
    loadComponent: () => import('./features/legal/privacy/privacy').then((m) => m.Privacy),
  },
  {
    path: 'terms',
    loadComponent: () => import('./features/legal/terms/terms').then((m) => m.Terms),
  },
  {
    path: 'notifications',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/notifications/notifications').then((m) => m.Notifications),
  },
    {
    path: 'admin/users',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('./features/admin/admin-users').then((m) => m.AdminUsers),
  },
  { path: '**', component: NotFound },
];
