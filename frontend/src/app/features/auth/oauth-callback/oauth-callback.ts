import { Component, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { Session } from '../../../core/auth/session';

const CODE_PATTERN = /^[0-9a-f]{64}$/;

@Component({
  imports: [RouterLink, MatButtonModule, MatCardModule, MatProgressBarModule, TranslocoPipe],
  selector: 'app-oauth-callback',
  styleUrl: './oauth-callback.scss',
  templateUrl: './oauth-callback.html',
})
export class OAuthCallback {
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly errorKey = signal<string | null>(null);

  constructor() {
    const params = this.route.snapshot.queryParamMap;
    if (params.get('error') === 'access_denied') {
      this.errorKey.set('auth.oauth.cancelled');
      return;
    }

    const code = params.get('code');
    if (!code || !CODE_PATTERN.test(code)) {
      this.errorKey.set('auth.oauth.failed');
      return;
    }

    this.session.loginWithOAuthCode(code).subscribe({
      next: () => void this.router.navigateByUrl('/'),
      error: (error: unknown) => {
        this.session.logout();
        this.errorKey.set(
          error instanceof HttpErrorResponse && error.status === 0
            ? 'errors.NETWORK'
            : 'auth.oauth.failed',
        );
      },
    });
  }
}
