import { inject, Injectable } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslocoService } from '@jsverse/transloco';

@Injectable({ providedIn: 'root' })
export class Notifier {
  private readonly snackBar = inject(MatSnackBar);
  private readonly transloco = inject(TranslocoService);

  success(key: string, params?: Record<string, unknown>): void {
    this.open(key, params, 3000);
  }

  error(key: string, params?: Record<string, unknown>): void {
    this.open(key, params, 6000);
  }

  private open(key: string, params: Record<string, unknown> | undefined, duration: number): void {
    this.snackBar.open(
      this.transloco.translate(key, params),
      this.transloco.translate('common.close'),
      { duration, politeness: 'polite' },
    );
  }
}
