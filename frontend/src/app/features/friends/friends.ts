import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatDialog } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  catchError,
  defer,
  EMPTY,
  finalize,
  forkJoin,
  merge,
  Observable,
  startWith,
  Subject,
  Subscription,
  switchMap,
} from 'rxjs';
import { apiErrorKey } from '../../core/api/api-error';
import { Friend, FriendRequest, UserSearchResult } from '../../core/api/models';
import { USER_SEARCH_MAX, USER_SEARCH_MIN, UsersApi } from '../../core/api/users-api';
import { FriendsApi } from '../../core/api/friends-api';
import { Realtime } from '../../core/realtime/realtime';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../shared/ui/notifier';
import { Avatar } from '../../shared/ui/avatar/avatar';

@Component({
  imports: [
    TranslocoPipe,
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    Avatar,
  ],
  selector: 'app-friends',
  styleUrl: './friends.scss',
  templateUrl: './friends.html',
})
export class Friends {
  private readonly usersApi = inject(UsersApi);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;
  private readonly friendsApi = inject(FriendsApi);
  private readonly realtime = inject(Realtime);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly refresh = new Subject<void>();
  private searched = false;

  protected readonly friends = signal<Friend[]>([]);
  protected readonly received = signal<FriendRequest[]>([]);
  protected readonly sent = signal<FriendRequest[]>([]);
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly loadErrorKey = signal<string | null>(null);
  protected readonly working = signal(false);

  protected readonly searchMin = USER_SEARCH_MIN;
  protected readonly searchMax = USER_SEARCH_MAX;
  protected readonly query = new FormControl('', {
    nonNullable: true,
    validators: [
      (control) =>
        String(control.value).trim().length < USER_SEARCH_MIN ? { minlength: true } : null,
      Validators.maxLength(USER_SEARCH_MAX),
    ],
  });
  protected readonly searchForm = new FormGroup({ q: this.query });
  protected readonly searching = signal(false);
  protected readonly results = signal<UserSearchResult[] | null>(null);
  protected readonly searchErrorKey = signal<string | null>(null);

  constructor() {
    merge(
      this.refresh,
      this.realtime.friendships,
      this.realtime.connections,
      this.realtime.friendPresence,
    )
      .pipe(
        startWith(null),
        switchMap(() =>
          defer(() => {
            this.loading.set(true);
            this.loadErrorKey.set(null);
            if (this.searched) this.search(true);
            return forkJoin({
              friends: this.friendsApi.list(),
              received: this.friendsApi.received(),
              sent: this.friendsApi.sent(),
            }).pipe(
              catchError((error: unknown) => {
                this.loadErrorKey.set(apiErrorKey(error));
                return EMPTY;
              }),
              finalize(() => this.loading.set(false)),
            );
          }),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(({ friends, received, sent }) => {
        this.friends.set(friends);
        this.received.set(received);
        this.sent.set(sent);
        this.loaded.set(true);
      });
    this.query.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.searched = false;
      this.request?.unsubscribe();
      this.results.set(null);
      this.searchErrorKey.set(null);
    });
  }

  protected search(refresh = false): void {
    if (this.query.invalid) {
      this.query.markAsTouched();
      return;
    }
    if (this.searching() && !refresh) return;
    this.request?.unsubscribe();
    this.searched = true;

    if (!refresh) this.results.set(null);
    this.searchErrorKey.set(null);
    this.searching.set(true);
    this.request = this.usersApi
      .searchUsers(this.query.value.trim())
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.searching.set(false)),
      )
      .subscribe({
        next: (users) => this.results.set(users),
        error: (error: unknown) => this.searchErrorKey.set(apiErrorKey(error)),
      });
  }

  protected reload(): void {
    this.refresh.next();
  }

  protected add(user: UserSearchResult): void {
    this.run(this.friendsApi.send(user.id), 'friends.feedback.sent');
  }

  protected accept(requestId: string): void {
    this.run(this.friendsApi.accept(requestId), 'friends.feedback.accepted');
  }

  protected deleteRequest(requestId: string, received: boolean): void {
    this.run(
      this.friendsApi.deleteRequest(requestId),
      received ? 'friends.feedback.rejected' : 'friends.feedback.cancelled',
    );
  }

  protected remove(friend: Friend): void {
    if (this.working()) return;
    this.dialog
      .open(ConfirmDialog, {
        data: {
          titleKey: 'friends.remove.title',
          messageKey: 'friends.remove.message',
          params: { name: friend.displayName },
          confirmKey: 'friends.actions.remove',
          danger: true,
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed === true)
          this.run(this.friendsApi.remove(friend.id), 'friends.feedback.removed');
      });
  }

  private run(operation: Observable<unknown>, successKey: string): void {
    if (this.working()) return;
    this.working.set(true);
    operation
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.working.set(false)),
      )
      .subscribe({
        next: () => {
          this.notifier.success(successKey);
          this.reload();
        },
        error: (error: unknown) => {
          this.notifier.error(apiErrorKey(error));
          // Refresh after a conflict: the other user may have changed the relationship.
          this.reload();
        },
      });
  }
}
