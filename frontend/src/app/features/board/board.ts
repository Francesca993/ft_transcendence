import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators, FormGroupDirective } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter } from 'rxjs';
import { apiErrorKey } from '../../core/api/api-error';
import { dueDateToApi, isOverdue } from '../../core/api/due-date';
import { Member, OrgRole, Task, TaskStatus } from '../../core/api/models';
import { OrganizationsApi } from '../../core/api/organizations-api';
import { CreateTaskRequest, TASK_DESCRIPTION_MAX, TASK_STATUSES, TASK_TITLE_MAX, TasksApi } from '../../core/api/tasks-api';
import { canInOrg } from '../../core/auth/permissions';
import { provideDatepickerLabels } from '../../core/i18n/datepicker-intl';
import { activeLang } from '../../core/i18n/language';
import { Session } from '../../core/auth/session';
import { BoardTaskEvent, Realtime } from '../../core/realtime/realtime';
import { LocalDatePipe } from '../../shared/pipes/local-date-pipe';
import { Avatar } from '../../shared/ui/avatar/avatar';
import { ConfirmDialog, ConfirmDialogData } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../shared/ui/notifier';

function byPosition(a: Task, b: Task): number {
  return a.position - b.position || a.createdAt.localeCompare(b.createdAt);
}

export function placed(
  tasks: readonly Task[],
  task: Task,
  status: TaskStatus,
  position: number,
): Task[] {
  if (!tasks.some((other) => other.id === task.id)) {
    return [...tasks, { ...task, status, position }];
  }

  const column = tasks
    .filter((other) => other.status === status && other.id !== task.id)
    .sort(byPosition);
  column.splice(position, 0, { ...task, status });
  const numbered = new Map(column.map((other, index) => [other.id, { ...other, position: index }]));
  return tasks.map((other) => numbered.get(other.id) ?? other);
}

@Component({
  providers: [provideDatepickerLabels()],
  imports: [
    Avatar,
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
    LocalDatePipe,
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatProgressBarModule,
    MatTooltipModule,
    MatDatepickerModule,
    TranslocoPipe,
  ],
  selector: 'app-board',
  styleUrl: './board.scss',
  templateUrl: './board.html',
})
export class Board {
  private readonly api = inject(TasksApi);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly realtime = inject(Realtime);
  private readonly session = inject(Session);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly organizationsApi = inject(OrganizationsApi);
  private listGen = 0;

  readonly orgId = input.required<string>();
  readonly projectId = input.required<string>();
  readonly role = input<OrgRole | null>(null);

  protected readonly lang = activeLang();
  protected readonly titleMax = TASK_TITLE_MAX;
  protected readonly descriptionMax = TASK_DESCRIPTION_MAX;
  protected readonly statuses = TASK_STATUSES;
  private readonly formDirective = viewChild(FormGroupDirective);
   protected readonly form = this.fb.group({
    title: [
      '',
      [Validators.required, Validators.pattern(/\S/), Validators.maxLength(TASK_TITLE_MAX)],
    ],
    description: ['', [Validators.maxLength(TASK_DESCRIPTION_MAX)]],
    dueDate: this.fb.control<Date | null>(null),
    assigneeId: this.fb.control<string | null>(null),
  });

  protected readonly showDetails = signal(false);
  protected readonly members = signal<Member[]>([]);
  private readonly membersById = computed(
    () => new Map(this.members().map((member) => [member.userId, member])),
  );

  protected readonly canCreate = computed(() => canInOrg(this.role(), 'task:create'));
  protected readonly canMove = computed(() => canInOrg(this.role(), 'task:update'));
  protected readonly canDelete = computed(() => canInOrg(this.role(), 'task:delete'));

  protected readonly tasks = signal<Task[] | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);
  protected readonly creating = signal(false);
  protected readonly createErrorKey = signal<string | null>(null);
  protected readonly moving = signal(false);
  protected readonly deletingTaskId = signal<string | null>(null);
  protected readonly viewers = signal<{ id: string; displayName: string }[]>([]);
  protected readonly viewerNames = computed(() => this.viewers().map((viewer) => viewer.displayName).join(', '));

  protected readonly columns = computed(() => {
    const tasks = this.tasks() ?? [];
    return TASK_STATUSES.map((status) => ({
      status,
      tasks: tasks.filter((task) => task.status === status).sort(byPosition),
    }));
  });

  protected taskLink(task: Task): string[] {
    return ['/organizations', this.orgId(), 'projects', this.projectId(), 'tasks', task.id];
  }

  protected overdue(task: Task): boolean {
    return task.status !== 'DONE' && isOverdue(task.dueDate);
  }

  protected assigneeOf(task: Task): Member | null {
    return task.assigneeId ? (this.membersById().get(task.assigneeId) ?? null) : null;
  }

  protected toggleDetails(): void {
    const show = !this.showDetails();
    this.showDetails.set(show);
    if (show) {
      this.loadMembers();
    } else {
      this.form.patchValue({ description: '', dueDate: null, assigneeId: null });
    }
  }

  constructor() {
    effect(() => {
      const orgId = this.orgId();
      const projectId = this.projectId();
      untracked(() => this.load(orgId, projectId));
    });
    effect(() => {
      const orgId = this.orgId();
      untracked(() => this.loadMembers(orgId));
    });
    effect((onCleanup) => {
      const projectId = this.projectId();
      this.viewers.set([]);
      this.realtime.watchBoard(projectId);
      onCleanup(() => this.realtime.leaveBoard(projectId));
    });
    this.realtime.tasks
      .pipe(
        filter((event) => event.projectId === this.projectId()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => this.applyRemote(event));
    this.realtime.removals
      .pipe(
        filter((event) => event.orgId === this.orgId() && event.userId === this.session.user()?.id),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.refresh());
    this.realtime.boardReady
      .pipe(
        filter((projectId) => projectId === this.projectId()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.refresh());
    this.realtime.viewers
      .pipe(
        filter((event) => event.projectId === this.projectId()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((event) => this.viewers.set(event.viewers));
  }

  protected load(orgId = this.orgId(), projectId = this.projectId()): void {
    const gen = ++this.listGen;
    this.tasks.set(null);
    this.loadErrorKey.set(null);
    this.api.list(orgId, projectId).subscribe({
      next: (tasks) => {
        if (gen === this.listGen) this.tasks.set(tasks);
      },
      error: (error: unknown) => {
        if (gen === this.listGen) this.loadErrorKey.set(apiErrorKey(error));
      },
    });
  }

  private loadMembers(orgId = this.orgId()): void {
    this.organizationsApi.members(orgId).subscribe({
      next: (members) => {
        if (orgId === this.orgId()) this.members.set(members);
      },
      error: () => {},
    });
  }

  // The socket carries the card. The list is read again only when that is not enough, or after a reconnect.
  private applyRemote(event: BoardTaskEvent): void {
    if (event.name === 'project.deleted') {
      this.refresh();
      return;
    }
    if (event.name === 'task.deleted') {
      const tasks = this.tasks();
      if (!tasks) {
        this.refresh();
        return;
      }
      this.listGen++;
      this.tasks.set(tasks.filter((task) => task.id !== event.entityId));
      return;
    }
    if (
      event.name === 'task.moved' &&
      event.to &&
      typeof event.position === 'number' &&
      typeof event.version === 'number'
    ) {
      const tasks = this.tasks();
      const current = tasks?.find((task) => task.id === event.entityId);
      if (!tasks || !current) {
        this.refresh();
        return;
      }
      if (current.version >= event.version) return;
      this.listGen++;
      this.tasks.set(placed(tasks, { ...current, version: event.version }, event.to, event.position));
      return;
    }
    if ((event.name === 'task.created' || event.name === 'task.updated') && event.task) {
      const card = event.task;
      const tasks = this.tasks();
      if (!tasks) {
        this.refresh();
        return;
      }
      if (tasks.some((task) => task.id === card.id && task.version > card.version)) return;
      this.listGen++;
      const without = tasks.filter((task) => task.id !== card.id);
      this.tasks.set(placed(without, card, card.status, card.position));
      return;
    }
    if (event.name === 'task.assigned') return;
    this.refresh();
  }

  // Keeps the cards on screen. A slow reply must not replace a newer one.
  private refresh(): void {
    const gen = ++this.listGen;
    const orgId = this.orgId();
    const projectId = this.projectId();
    this.api.list(orgId, projectId).subscribe({
      next: (tasks) => {
        if (gen === this.listGen) this.tasks.set(tasks);
      },
      error: (error: unknown) => {
        if (gen !== this.listGen) return;
        if (error instanceof HttpErrorResponse && (error.status === 404 || error.status === 403)) {
          this.tasks.set(null);
          this.loadErrorKey.set(apiErrorKey(error));
          return;
        }
        if (!this.tasks()) {
          this.loadErrorKey.set(apiErrorKey(error));
          return;
        }
        this.notifier.error(apiErrorKey(error));
      },
    });
  }

  protected create(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.creating()) {
      return;
    }
    this.creating.set(true);
    this.createErrorKey.set(null);
    this.api
      .create(this.orgId(), this.projectId(), this.createRequest())
      .subscribe({
        next: (task) => {
          this.creating.set(false);
          if (!this.tasks()) {
            this.refresh();
          } else {
            this.listGen++;
            this.tasks.update((tasks) => {
              const current = tasks ?? [];
              const existing = current.find((item) => item.id === task.id);
              if (existing && existing.version > task.version) return current;
              return existing
                ? current.map((item) => (item.id === task.id ? task : item))
                : [...current, task];
            });
          }
          this.formDirective()?.resetForm();
          this.notifier.success('board.create.done', { title: task.title });
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createErrorKey.set(apiErrorKey(error));
        },
      });
  }

  private createRequest(): CreateTaskRequest {
    const { title, description, dueDate, assigneeId } = this.form.getRawValue();
    const request: CreateTaskRequest = { title: title.trim() };
    if (description.trim()) request.description = description.trim();
    const due = dueDateToApi(dueDate);
    if (due) request.dueDate = due;
    if (assigneeId) request.assigneeId = assigneeId;
    return request;
  }

  protected deleteTask(task: Task): void {
    if (!this.canDelete() || this.moving() || this.deletingTaskId()) return;

    const data: ConfirmDialogData = {
      titleKey: 'board.delete.confirmTitle',
      messageKey: 'board.delete.confirmText',
      params: { title: task.title },
      confirmKey: 'board.delete.submit',
      danger: true,
    };
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed !== true || this.moving() || this.deletingTaskId()) return;

        this.deletingTaskId.set(task.id);
        this.api.remove(this.orgId(), this.projectId(), task.id).subscribe({
          next: () => {
            this.deletingTaskId.set(null);
            if (!this.tasks()) {
              this.refresh();
            } else {
              this.listGen++;
              this.tasks.update((tasks) => tasks?.filter((item) => item.id !== task.id) ?? null);
            }
            this.notifier.success('board.delete.done', { title: task.title });
          },
          error: (error: unknown) => {
            this.deletingTaskId.set(null);
            this.notifier.error(apiErrorKey(error));
          },
        });
      });
  }

  protected drop(event: CdkDragDrop<TaskStatus, TaskStatus, Task>): void {
    if (event.previousContainer === event.container && event.previousIndex === event.currentIndex) {
      return;
    }
    this.move(event.item.data, event.container.data, event.currentIndex);
  }
  protected moveToEnd(task: Task, status: TaskStatus): void {
    const column = this.columns().find((c) => c.status === status);
    this.move(task, status, column?.tasks.length ?? 0);
  }

  private move(task: Task, status: TaskStatus, position: number): void {
    const before = this.tasks();
    if (!before || this.moving() || this.deletingTaskId()) {
      return;
    }
    this.listGen++;
    this.tasks.set(placed(before, task, status, position));
    this.moving.set(true);
    this.api
      .move(this.orgId(), this.projectId(), task.id, { version: task.version, status, position })
      .subscribe({
        next: (moved) => {
          this.moving.set(false);
          this.tasks.update(
            (tasks) => tasks?.map((other) => other.id === moved.id && other.version <= moved.version ? moved : other) ?? null,
          );
        },
        error: (error: unknown) => {
          this.moving.set(false);
          this.notifier.error(apiErrorKey(error));
          this.load();
        },
      });
  }
}
