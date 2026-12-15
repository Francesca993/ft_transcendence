import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { catchError, of, Observable, switchMap, tap } from 'rxjs';
import { AuthApi, LoginRequest, Me } from './auth-api';

const TOKEN_KEY = 'accessToken';

@Injectable({ providedIn: 'root' })
export class Session {
  private readonly api = inject(AuthApi);

  private readonly tokenSignal = signal<string | null>(this.readToken());
  private readonly userSignal = signal<Me | null>(null);

  readonly token = this.tokenSignal.asReadonly();
  readonly user = this.userSignal.asReadonly();
  readonly isLoggedIn = computed(() => this.tokenSignal() != null);

  login(credentials: LoginRequest): Observable<Me> {
    return this.api.login(credentials).pipe(
      tap(({ accessToken }) => this.saveToken(accessToken)),
      switchMap(() => this.loadUser()),
    );
  }

  loginWithOAuthCode(code: string): Observable<Me> {
    return this.api.exchangeOAuthCode(code).pipe(
      tap(({ accessToken }) => this.saveToken(accessToken)),
      switchMap(() => this.loadUser()),
    );
  }

  loadUser(): Observable<Me> {
    return this.api.me().pipe(tap((user) => this.userSignal.set(user)));
  }

  restore(): Observable<Me | null> {
    if (!this.tokenSignal()) {
      return of(null);
    }
    return this.loadUser().pipe(
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && [401, 404].includes(error.status)) {
          this.logout();
        }
        return of(null);
      }),
    );
  }

  updateUser(changes: Partial<Me>): void {
    this.userSignal.update((user) => (user ? { ...user, ...changes } : user));
  }

  logout(): void {
    this.saveToken(null);
    this.userSignal.set(null);
  }

  private saveToken(token: string | null): void {
    this.tokenSignal.set(token);
    try {
      if (token) {
        sessionStorage.setItem(TOKEN_KEY, token);
      } else {
        sessionStorage.removeItem(TOKEN_KEY);
      }
    } catch {}
  }

  private readToken(): string | null {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }
}
