import { effect, inject, Injectable, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { Session } from './session';

const MAX_DELAY = 2_147_483_647;

@Injectable({ providedIn: 'root' })
export class SessionExpiry {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      const token = this.session.token();
      untracked(() => this.schedule(token));
    });
  }

  private schedule(token: string | null): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const expiresAt = token ? tokenExpiry(token) : null;
    if (expiresAt === null) {
      return;
    }
    const delay = Math.min(Math.max(expiresAt - Date.now(), 0), MAX_DELAY);
    this.timer = setTimeout(() => this.expire(), delay);
  }

  private expire(): void {
    this.session.logout();
    void this.router.navigate(['/login'], {
      queryParams: { returnUrl: this.router.url, expired: 1 },
    });
  }
}

export function tokenExpiry(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}
