import { Component, computed, inject } from '@angular/core';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatBadgeModule } from '@angular/material/badge';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { LanguageSwitcher } from '../../i18n/language-switcher/language-switcher';
import { Session } from '../../auth/session';
import { Avatar } from '../../../shared/ui/avatar/avatar';
import { UnreadNotifications } from '../../../features/notifications/unread-notifications';
import { canInSystem } from '../../auth/permissions';

const PUBLIC_LINKS = [{ path: '/', label: 'nav.home' }];
const MEMBER_LINKS = [
  { path: '/friends', label: 'nav.friends' },
  { path: '/organizations', label: 'nav.organizations' },
  { path: '/search', label: 'nav.search' },
  { path: '/data-tools', label: 'nav.dataTools' },
];

@Component({
  imports: [
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatBadgeModule,
    RouterLink,
    RouterLinkActive,
    TranslocoPipe,
    LanguageSwitcher,
    Avatar,
  ],
  selector: 'app-header',
  styleUrl: './header.scss',
  templateUrl: './header.html',
})
export class Header {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  protected readonly unread = inject(UnreadNotifications);
  protected readonly links = computed(() =>
    this.session.isLoggedIn() ? [...PUBLIC_LINKS, ...MEMBER_LINKS] : PUBLIC_LINKS,
  );

  protected readonly canManageUsers = computed(() =>
    canInSystem(this.session.user()?.systemRole, 'user:list'),
  );

  protected logout(): void {
    this.session.logout();
    void this.router.navigate(['/']);
  }
}
