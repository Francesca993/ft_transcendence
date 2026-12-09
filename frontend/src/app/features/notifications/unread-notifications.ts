import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { catchError, EMPTY, map, merge, of, Subject, switchMap } from 'rxjs';
import { NotificationsApi } from '../../core/api/notifications-api';
import { Session } from '../../core/auth/session';
import { Realtime } from '../../core/realtime/realtime';

@Injectable({ providedIn: 'root' })
export class UnreadNotifications {
  private readonly api = inject(NotificationsApi);
  private readonly session = inject(Session);
  private readonly realtime = inject(Realtime);
  private readonly refresh = new Subject<void>();
  private readonly countSignal = signal(0);

  readonly count = this.countSignal.asReadonly();

  constructor() {
    merge(
      toObservable(this.session.token),
      this.realtime.notifications,
      this.realtime.connections,
      this.refresh,
    )
      .pipe(
        switchMap(() => {
          if (!this.session.token()) {
            return of(0);
          }
          return this.api.list(1, 1, true).pipe(
            map((page) => page.total),
            catchError(() => EMPTY),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((total) => this.countSignal.set(total));
  }

  reload(): void {
    this.refresh.next();
  }
}
