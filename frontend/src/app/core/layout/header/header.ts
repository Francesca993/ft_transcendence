import { Component, inject } from '@angular/core';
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

  protected logout(): void {
    this.session.logout();
    void this.router.navigate(['/']);
  }
}
