import { Component, inject, Injector } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { TranslocoPipe } from '@jsverse/transloco';
import { Language } from '../language';
import { Session } from '../../auth/session';
import { UsersApi } from '../../api/users-api';

@Component({
  selector: 'app-language-switcher',
  imports: [MatButtonModule, MatIconModule, MatMenuModule, TranslocoPipe],
  styleUrl: './language-switcher.scss',
  templateUrl: './language-switcher.html',
})
export class LanguageSwitcher {
  protected readonly language = inject(Language);
  private readonly session = inject(Session);
  private readonly usersApi = inject(UsersApi);
  private readonly injector = inject(Injector);

  protected select(lang: string): void {
    this.language.use(lang);
    if (!this.session.isLoggedIn()) {
      return;
    }
    this.usersApi.updateMe({ preferredLanguage: lang }).subscribe({
      next: (user) => this.session.updateUser({ preferredLanguage: user.preferredLanguage }),
      error: () => void this.warnNotSaved(),
    });
  }
  private async warnNotSaved(): Promise<void> {
    const { Notifier } = await import('../../../shared/ui/notifier');
    this.injector.get(Notifier).error('profile.languageNotSaved');
  }
}
