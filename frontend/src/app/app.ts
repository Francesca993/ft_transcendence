import { Component, computed, effect, inject, untracked } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Header } from './core/layout/header/header';
import { Footer } from './core/layout/footer/footer';
import { TranslocoPipe } from '@jsverse/transloco';
import { Session } from './core/auth/session';
import { SessionExpiry } from './core/auth/session-expiry';
import { Language } from './core/i18n/language';

@Component({
  imports: [RouterOutlet, Header, Footer, TranslocoPipe],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  constructor() {
    const session = inject(Session);
    const language = inject(Language);
    inject(SessionExpiry);
    const preferred = computed(() => session.user()?.preferredLanguage);
    effect(() => {
      const lang = preferred();
      if (lang) {
        untracked(() => language.use(lang));
      }
    });
  }
}
