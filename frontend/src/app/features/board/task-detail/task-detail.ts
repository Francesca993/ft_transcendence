import { Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe } from '@jsverse/transloco';
import { apiErrorKey } from '../../../core/api/api-error';
import { dueDateFromApi, dueDateToApi } from '../../../core/api/due-date';
import { Member, Task } from '../../../core/api/models';
import { OrganizationsApi } from '../../../core/api/organizations-api';
import { TASK_DESCRIPTION_MAX, TASK_TITLE_MAX, TasksApi } from '../../../core/api/tasks-api';
import { canInOrg } from '../../../core/auth/permissions';
import { Session } from '../../../core/auth/session';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../../shared/ui/notifier';
import { TaskComments } from '../task-comments/task-comments';

@Component({
  imports: [
    TaskComments,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    TranslocoPipe,
  ],
  selector: 'app-task-detail',
  styleUrl: './task-detail.scss',
  templateUrl: './task-detail.html',
})
export class TaskDetail {
  private readonly api = inject(TasksApi);
  private readonly organizationsApi = inject(OrganizationsApi);
  private readonly session = inject(Session);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly titleMax = TASK_TITLE_MAX;
  protected readonly descriptionMax = TASK_DESCRIPTION_MAX;
  protected readonly form = this.fb.group({
    title: [
      '',
      [Validators.required, Validators.pattern(/\S/), Validators.maxLength(TASK_TITLE_MAX)],
    ],
    description: ['', [Validators.maxLength(TASK_DESCRIPTION_MAX)]],
    dueDate: this.fb.control<Date | null>(null),
    assigneeId: this.fb.control<string | null>(null),
  });

  protected readonly orgId = signal('');
  protected readonly projectId = signal('');
  private readonly taskId = signal('');
  protected readonly task = signal<Task | null>(null);
  protected readonly members = signal<Member[]>([]);
  protected readonly loadErrorKey = signal<string | null>(null);

  protected readonly saving = signal(false);
  protected readonly saveErrorKey = signal<string | null>(null);

  protected readonly conflict = signal(false);
  protected readonly deleting = signal(false);

  protected readonly role = computed(
    () => this.session.user()?.organizations.find((org) => org.id === this.orgId())?.role ?? null,
  );
  protected readonly canEdit = computed(() => canInOrg(this.role(), 'task:update'));
  protected readonly canDelete = computed(() => canInOrg(this.role(), 'task:delete'));

  constructor() {
    this.session.loadUser().subscribe({ error: () => {} });

    effect(() => {
      if (this.canEdit()) {
        this.form.enable();
      } else {
        this.form.disable();
      }
    });
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.orgId.set(params.get('orgId') ?? '');
        this.projectId.set(params.get('projectId') ?? '');
        this.taskId.set(params.get('taskId') ?? '');
        this.load();
        this.loadMembers();
      });
  }

  protected load(): void {
    this.task.set(null);
    this.loadErrorKey.set(null);
    this.saveErrorKey.set(null);
    this.conflict.set(false);
    this.api.get(this.orgId(), this.projectId(), this.taskId()).subscribe({
      next: (task) => this.show(task),
      error: (error: unknown) => this.loadErrorKey.set(apiErrorKey(error)),
    });
  }

  protected save(): void {
    const task = this.task();
    if (!task) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.saving()) {
      return;
    }
    const { title, description, dueDate, assigneeId } = this.form.getRawValue();
    this.saving.set(true);
    this.saveErrorKey.set(null);
    this.conflict.set(false);
    this.api
      .update(this.orgId(), this.projectId(), task.id, {
        version: task.version,
        title: title.trim(),
        description: description.trim() || null,
        dueDate: dueDateToApi(dueDate),
        assigneeId,
      })
      .subscribe({
        next: (updated) => {
          this.saving.set(false);
          this.show(updated);
          this.notifier.success('tasks.edit.saved');
        },
        error: (error: unknown) => {
          this.saving.set(false);
          if (error instanceof HttpErrorResponse && error.status === 409) {
            this.conflict.set(true);
          } else {
            this.saveErrorKey.set(apiErrorKey(error));
          }
        },
      });
  }

  protected clearDueDate(): void {
    this.form.controls.dueDate.setValue(null);
    this.form.controls.dueDate.markAsDirty();
  }

  protected deleteTask(): void {
    const title = this.task()?.title ?? '';
    const data: ConfirmDialogData = {
      titleKey: 'tasks.delete.confirmTitle',
      messageKey: 'tasks.delete.confirmText',
      params: { title },
      confirmKey: 'tasks.delete.submit',
      danger: true,
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed !== true) {
          return;
        }
        this.deleting.set(true);
        this.api.remove(this.orgId(), this.projectId(), this.taskId()).subscribe({
          next: () => {
            this.notifier.success('tasks.delete.done', { title });
            void this.router.navigate([
              '/organizations',
              this.orgId(),
              'projects',
              this.projectId(),
            ]);
          },
          error: (error: unknown) => {
            this.deleting.set(false);
            this.notifier.error(apiErrorKey(error));
          },
        });
      });
  }

  private loadMembers(): void {
    this.organizationsApi.members(this.orgId()).subscribe({
      next: (members) => this.members.set(members),
      error: () => this.members.set([]),
    });
  }

  private show(task: Task): void {
    this.task.set(task);
    this.form.reset({
      title: task.title,
      description: task.description ?? '',
      dueDate: dueDateFromApi(task.dueDate),
      assigneeId: task.assigneeId,
    });
  }
}
