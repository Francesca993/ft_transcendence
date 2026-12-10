import {
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
  FormGroupDirective,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter, merge } from 'rxjs';
import { apiErrorKey } from '../../../core/api/api-error';
import { COMMENT_TEXT_MAX, CommentsApi } from '../../../core/api/comments-api';
import { OrgRole, TaskComment } from '../../../core/api/models';
import { canInOrg } from '../../../core/auth/permissions';
import { Session } from '../../../core/auth/session';
import { activeLang } from '../../../core/i18n/language';
import { Realtime } from '../../../core/realtime/realtime';
import { LocalDatePipe } from '../../../shared/pipes/local-date-pipe';
import { Avatar } from '../../../shared/ui/avatar/avatar';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../../shared/ui/notifier';

@Component({
  imports: [
    Avatar,
    LocalDatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
  selector: 'app-task-comments',
  styleUrl: './task-comments.scss',
  templateUrl: './task-comments.html',
})
export class TaskComments {
  private readonly api = inject(CommentsApi);
  private readonly session = inject(Session);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly realtime = inject(Realtime);
  private listGen = 0;

  readonly orgId = input.required<string>();
  readonly projectId = input.required<string>();
  readonly taskId = input.required<string>();
  readonly role = input<OrgRole | null>(null);

  protected readonly lang = activeLang();
  protected readonly textMax = COMMENT_TEXT_MAX;
  private readonly formDirective = viewChild(FormGroupDirective);
  protected readonly form = this.fb.group({
    text: [
      '',
      [Validators.required, Validators.pattern(/\S/), Validators.maxLength(COMMENT_TEXT_MAX)],
    ],
  });

  protected readonly comments = signal<TaskComment[] | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);
  protected readonly sending = signal(false);
  protected readonly sendErrorKey = signal<string | null>(null);

  protected readonly canCreate = computed(() => canInOrg(this.role(), 'comment:create'));

  constructor() {
    effect(() => {
      const ids = [this.orgId(), this.projectId(), this.taskId()] as const;
      untracked(() => this.load(...ids));
    });
    merge(
      this.realtime.comments.pipe(filter((event) => event.taskId === this.taskId())),
      this.realtime.boardReady.pipe(filter((projectId) => projectId === this.projectId())),
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.refresh());
  }

  protected canDelete(comment: TaskComment): boolean {
    const role = this.role();
    if (canInOrg(role, 'comment:delete')) {
      return true;
    }
    const mine = comment.author != null && comment.author.id === this.session.user()?.id;
    return mine && canInOrg(role, 'comment:delete-own');
  }

  protected load(orgId = this.orgId(), projectId = this.projectId(), taskId = this.taskId()): void {
    this.comments.set(null);
    this.loadErrorKey.set(null);
    this.refresh(orgId, projectId, taskId);
  }

  private refresh(
    orgId = this.orgId(),
    projectId = this.projectId(),
    taskId = this.taskId(),
  ): void {
    const gen = ++this.listGen;
    this.api.list(orgId, projectId, taskId).subscribe({
      next: (comments) => {
        if (gen !== this.listGen) return;
        this.comments.set(comments);
        this.loadErrorKey.set(null);
      },
      error: (error: unknown) => {
        if (gen !== this.listGen) return;
        if (this.comments()) this.notifier.error(apiErrorKey(error));
        else this.loadErrorKey.set(apiErrorKey(error));
      },
    });
  }

  protected send(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.sending()) {
      return;
    }
    this.sending.set(true);
    this.sendErrorKey.set(null);
    this.api
      .create(this.orgId(), this.projectId(), this.taskId(), this.form.getRawValue().text.trim())
      .subscribe({
        next: (comment) => {
          this.sending.set(false);
          this.comments.update((comments) =>
            comments?.some((other) => other.id === comment.id)
              ? comments
              : [...(comments ?? []), comment],
          );
          this.formDirective()?.resetForm();
        },
        error: (error: unknown) => {
          this.sending.set(false);
          this.sendErrorKey.set(apiErrorKey(error));
        },
      });
  }

  protected remove(comment: TaskComment): void {
    const data: ConfirmDialogData = {
      titleKey: 'tasks.comments.confirmTitle',
      messageKey: 'tasks.comments.confirmText',
      confirmKey: 'common.delete',
      danger: true,
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed !== true) {
          return;
        }
        this.api.remove(this.orgId(), this.projectId(), this.taskId(), comment.id).subscribe({
          next: () => {
            this.comments.update(
              (comments) => comments?.filter((other) => other.id !== comment.id) ?? null,
            );
            this.notifier.success('tasks.comments.deleted');
          },
          error: (error: unknown) => this.notifier.error(apiErrorKey(error)),
        });
      });
  }
}
