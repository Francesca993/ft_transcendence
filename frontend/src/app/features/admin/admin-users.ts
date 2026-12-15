import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { catchError, defer, EMPTY, finalize, startWith, Subject, switchMap } from 'rxjs';
import { AdminApi } from '../../core/api/admin-api';
import { apiErrorKey } from '../../core/api/api-error';
import { Page, User } from '../../core/api/models';
import { USER_SEARCH_MAX } from '../../core/api/users-api';
import { Session } from '../../core/auth/session';
import { activeLang } from '../../core/i18n/language';
import { LocalDatePipe } from '../../shared/pipes/local-date-pipe';
import { Avatar } from '../../shared/ui/avatar/avatar';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../shared/ui/notifier';
import { UserEditData, UserEditDialog } from './user-edit-dialog/user-edit-dialog';

export const ADMIN_USERS_PAGE_SIZE = 20;

@Component({
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
    LocalDatePipe,
    Avatar,
  ],
  selector: 'app-admin-users',
  styleUrl: './admin-users.scss',
  templateUrl: './admin-users.html',
})
export class AdminUsers {
  private readonly api = inject(AdminApi);
  private readonly session = inject(Session);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly refresh = new Subject<void>();

  protected readonly lang = activeLang();
  protected readonly searchMax = USER_SEARCH_MAX;
  protected readonly searchForm = inject(NonNullableFormBuilder).group({
    q: ['', [Validators.maxLength(USER_SEARCH_MAX)]],
  });

  protected readonly query = signal('');
  protected readonly page = signal(1);
  protected readonly result = signal<Page<User> | null>(null);
  protected readonly loading = signal(false);
  protected readonly deleting = signal(false);
  protected readonly errorKey = signal<string | null>(null);
  protected readonly myId = computed(() => this.session.user()?.id ?? null);
  protected readonly pages = computed(() => {
    const result = this.result();
    return result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  });

  constructor() {
    this.refresh
      .pipe(
        startWith(null),
        switchMap(() =>
          defer(() => {
            this.loading.set(true);
            this.errorKey.set(null);
            return this.api.users(this.page(), ADMIN_USERS_PAGE_SIZE, this.query()).pipe(
              catchError((error: unknown) => {
                this.errorKey.set(apiErrorKey(error));
                return EMPTY;
              }),
              finalize(() => this.loading.set(false)),
            );
          }),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((result) => {
        if (result.items.length === 0 && result.page > 1) {
          this.goTo(result.page - 1);
          return;
        }
        this.result.set(result);
      });
  }

  protected reload(): void {
    this.refresh.next();
  }

  protected goTo(page: number): void {
    this.page.set(page);
    this.reload();
  }

  protected search(): void {
    if (this.searchForm.invalid) {
      return;
    }
    this.query.set(this.searchForm.controls.q.value.trim());
    this.goTo(1);
  }

  protected showAll(): void {
    this.searchForm.reset();
    this.search();
  }

  protected edit(user: User): void {
    const self = user.id === this.myId();
    const data: UserEditData = { user, self };
    this.dialog
      .open<UserEditDialog, UserEditData, User>(UserEditDialog, { data, width: '420px' })
      .afterClosed()
      .subscribe((updated) => {
        if (!updated) {
          return;
        }
        if (self) {
          this.session.updateUser({ displayName: updated.displayName });
        }
        this.notifier.success('admin.edit.saved', { name: updated.displayName });
        this.reload();
      });
  }

  protected remove(user: User): void {
    const data: ConfirmDialogData = {
      titleKey: 'admin.delete.title',
      messageKey: 'admin.delete.text',
      params: { name: user.displayName, email: user.email },
      confirmKey: 'common.delete',
      danger: true,
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed === true) {
          this.confirmRemove(user);
        }
      });
  }

  private confirmRemove(user: User): void {
    const params = { name: user.displayName };
    this.deleting.set(true);
    this.api
      .deleteUser(user.id)
      .pipe(finalize(() => this.deleting.set(false)))
      .subscribe({
        next: () => {
          this.notifier.success('admin.delete.done', params);
          this.reload();
        },
        error: (error: unknown) => {
          const key = apiErrorKey(error);
          this.notifier.error(
            key === 'errors.LAST_MODERATOR' ? 'admin.delete.lastModerator' : key,
            params,
          );
          this.reload();
        },
      });
  }
}
