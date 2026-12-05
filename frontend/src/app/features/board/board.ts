import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { apiErrorKey } from '../../core/api/api-error';
import { OrgRole, Task, TaskStatus } from '../../core/api/models';
import { TASK_STATUSES, TASK_TITLE_MAX, TasksApi } from '../../core/api/tasks-api';
import { canInOrg } from '../../core/auth/permissions';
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
  const column = tasks
    .filter((other) => other.status === status && other.id !== task.id)
    .sort(byPosition);
  column.splice(position, 0, { ...task, status });
  const numbered = new Map(column.map((other, index) => [other.id, { ...other, position: index }]));
  return tasks.map((other) => numbered.get(other.id) ?? other);
}

@Component({
  imports: [
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
  selector: 'app-board',
  styleUrl: './board.scss',
  templateUrl: './board.html',
})
export class Board {
  private readonly api = inject(TasksApi);
  private readonly notifier = inject(Notifier);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly orgId = input.required<string>();
  readonly projectId = input.required<string>();
  readonly role = input<OrgRole | null>(null);

  protected readonly titleMax = TASK_TITLE_MAX;
  protected readonly statuses = TASK_STATUSES;
  protected readonly form = this.fb.group({
    title: [
      '',
      [Validators.required, Validators.pattern(/\S/), Validators.maxLength(TASK_TITLE_MAX)],
    ],
  });

  protected readonly canCreate = computed(() => canInOrg(this.role(), 'task:create'));
  protected readonly canMove = computed(() => canInOrg(this.role(), 'task:update'));

  protected readonly tasks = signal<Task[] | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);
  protected readonly creating = signal(false);
  protected readonly createErrorKey = signal<string | null>(null);
  protected readonly moving = signal(false);

  protected readonly columns = computed(() => {
    const tasks = this.tasks() ?? [];
    return TASK_STATUSES.map((status) => ({
      status,
      tasks: tasks.filter((task) => task.status === status).sort(byPosition),
    }));
  });

  constructor() {
    effect(() => {
      const orgId = this.orgId();
      const projectId = this.projectId();
      untracked(() => this.load(orgId, projectId));
    });
  }

  protected load(orgId = this.orgId(), projectId = this.projectId()): void {
    this.tasks.set(null);
    this.loadErrorKey.set(null);
    this.api.list(orgId, projectId).subscribe({
      next: (tasks) => this.tasks.set(tasks),
      error: (error: unknown) => this.loadErrorKey.set(apiErrorKey(error)),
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
      .create(this.orgId(), this.projectId(), { title: this.form.getRawValue().title.trim() })
      .subscribe({
        next: (task) => {
          this.creating.set(false);
          this.tasks.update((tasks) => [...(tasks ?? []), task]);
          this.form.reset();
          this.notifier.success('board.create.done', { title: task.title });
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createErrorKey.set(apiErrorKey(error));
        },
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
    if (!before || this.moving()) {
      return;
    }
    this.tasks.set(placed(before, task, status, position));
    this.moving.set(true);
    this.api
      .move(this.orgId(), this.projectId(), task.id, { version: task.version, status, position })
      .subscribe({
        next: (moved) => {
          this.moving.set(false);
          this.tasks.update(
            (tasks) => tasks?.map((other) => (other.id === moved.id ? moved : other)) ?? null,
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
