import { Component, inject, signal } from '@angular/core';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { Session } from '../../core/auth/session';
import { apiErrorKey } from '../../core/api/api-error';
import { User } from '../../core/api/models';
import { AVATAR_TYPES, MAX_AVATAR_BYTES, UsersApi } from '../../core/api/users-api';
import { DEFAULT_LANG, isLang, Language, LANGS } from '../../core/i18n/language';
import { Avatar } from '../../shared/ui/avatar/avatar';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../shared/ui/notifier';
import { AuthApi } from '../../core/auth/auth-api';
import { BrowserLocation } from '../../core/auth/browser-location';

const LINK_ERRORS = new Set([
  'OAUTH_IDENTITY_ALREADY_LINKED',
  'OAUTH_PROVIDER_ALREADY_LINKED',
  'OAUTH_LINK_CONFLICT',
]);

@Component({
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
    Avatar,
  ],
  selector: 'app-profile',
  styleUrl: './profile.scss',
  templateUrl: './profile.html',
})
export class Profile {
  private readonly session = inject(Session);
  private readonly usersApi = inject(UsersApi);
  private readonly language = inject(Language);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly authApi = inject(AuthApi);
  private readonly browser = inject(BrowserLocation);

  protected readonly user = this.session.user;
  protected readonly languages = LANGS;
  protected readonly maxAvatarMb = MAX_AVATAR_BYTES / (1024 * 1024);
  protected readonly form = this.fb.group({
    displayName: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(80)]],
    preferredLanguage: [DEFAULT_LANG as string, [Validators.required]],
  });

  protected readonly loadErrorKey = signal<string | null>(null);

  protected readonly saving = signal(false);
  protected readonly profileErrorKey = signal<string | null>(null);

  protected readonly uploading = signal(false);
  protected readonly progress = signal(0);
  protected readonly avatarErrorKey = signal<string | null>(null);

  protected readonly deleting = signal(false);
  protected readonly deleteErrorKey = signal<string | null>(null);

  protected readonly linking = signal(false);
  protected readonly linkErrorKey = signal<string | null>(null);

  constructor() {
    const current = this.session.user();
    if (current) {
      this.fill(current);
    }

    this.session.loadUser().subscribe({
      next: (user) => {
        if (this.form.pristine) {
          this.fill(user);
        }
      },
      error: (error: unknown) => this.loadErrorKey.set(apiErrorKey(error)),
    });
    this.readLinkResult();
  }

  protected linkFortyTwo(): void {
    this.linking.set(true);
    this.linkErrorKey.set(null);
    this.authApi.linkFortyTwo().subscribe({
      next: ({ authorizationUrl }) => this.browser.assign(authorizationUrl),
      error: (error: unknown) => {
        this.linking.set(false);
        this.linkErrorKey.set(apiErrorKey(error));
      },
    });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { displayName, preferredLanguage } = this.form.getRawValue();
    this.saving.set(true);
    this.profileErrorKey.set(null);

    this.usersApi.updateMe({ displayName: displayName.trim(), preferredLanguage }).subscribe({
      next: (user) => {
        this.saving.set(false);
        this.session.updateUser(user);
        this.language.use(user.preferredLanguage);
        this.fill(user);
        this.notifier.success('profile.details.saved');
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.profileErrorKey.set(apiErrorKey(error));
      },
    });
  }
  protected pickAvatar(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.avatarErrorKey.set(null);
    if (!AVATAR_TYPES.includes(file.type)) {
      this.avatarErrorKey.set('profile.avatar.wrongType');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      this.avatarErrorKey.set('profile.avatar.tooBig');
      return;
    }

    this.uploading.set(true);
    this.progress.set(0);
    this.usersApi.uploadAvatar(file).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.progress.set(Math.round((100 * event.loaded) / event.total));
        } else if (event.type === HttpEventType.Response) {
          this.uploading.set(false);
          if (event.body) {
            this.session.updateUser({ avatarUrl: event.body.avatarUrl });
          }
          this.notifier.success('profile.avatar.saved');
        }
      },
      error: (error: unknown) => {
        this.uploading.set(false);
        const invalid = error instanceof HttpErrorResponse && error.status === 400;
        this.avatarErrorKey.set(invalid ? 'profile.avatar.invalid' : apiErrorKey(error));
      },
    });
  }

  protected deleteAccount(): void {
    const data: ConfirmDialogData = {
      titleKey: 'profile.delete.confirmTitle',
      messageKey: 'profile.delete.confirmText',
      confirmKey: 'profile.delete.submit',
      danger: true,
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed === true) {
          this.confirmDelete();
        }
      });
  }

  private confirmDelete(): void {
    this.deleting.set(true);
    this.deleteErrorKey.set(null);
    this.usersApi.deleteMe().subscribe({
      next: () => {
        this.session.logout();
        this.notifier.success('profile.delete.done');
        void this.router.navigate(['/']);
      },
      error: (error: unknown) => {
        this.deleting.set(false);
        const key = apiErrorKey(error);
        this.deleteErrorKey.set(
          key === 'errors.LAST_MODERATOR' ? 'profile.delete.lastModerator' : key,
        );
      },
    });
  }

  private readLinkResult(): void {
    const result = this.route.snapshot.queryParamMap.get('oauth_link');
    if (!result) {
      return;
    }
    if (result === 'success') {
      this.notifier.success('profile.oauth.linked');
    } else {
      this.linkErrorKey.set(LINK_ERRORS.has(result) ? `errors.${result}` : 'errors.UNKNOWN');
    }
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  private fill(user: User): void {
    this.form.reset({
      displayName: user.displayName,
      preferredLanguage: isLang(user.preferredLanguage) ? user.preferredLanguage : DEFAULT_LANG,
    });
  }
}
