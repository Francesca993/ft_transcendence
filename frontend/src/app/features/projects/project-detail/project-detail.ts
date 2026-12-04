import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { apiErrorKey } from '../../../core/api/api-error';
import { Project } from '../../../core/api/models';
import { PROJECT_DESCRIPTION_MAX, PROJECT_NAME_MAX, ProjectsApi } from '../../../core/api/projects-api';
import { canInOrg, OrgAction } from '../../../core/auth/permissions';
import { Session } from '../../../core/auth/session';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../../shared/ui/notifier';
import { Board } from '../../board/board';

@Component({
  imports: [
    Board,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
  selector: 'app-project-detail',
  styleUrl: './project-detail.scss',
  templateUrl: './project-detail.html',
})
export class ProjectDetail {
  private readonly api = inject(ProjectsApi);
  private readonly session = inject(Session);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly nameMax = PROJECT_NAME_MAX;
  protected readonly descriptionMax = PROJECT_DESCRIPTION_MAX;
  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(PROJECT_NAME_MAX)]],
    description: ['', [Validators.maxLength(PROJECT_DESCRIPTION_MAX)]],
  });

  protected readonly orgId = signal('');
  private readonly projectId = signal('');
  protected readonly project = signal<Project | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);

  // The role comes from the organizations of the user, reloaded below so a role changed since login counts.
  protected readonly organization = computed(() =>
    this.session.user()?.organizations.find((org) => org.id === this.orgId()),
  );

  protected readonly saving = signal(false);
  protected readonly saveErrorKey = signal<string | null>(null);
  protected readonly deleting = signal(false);

  constructor() {
    this.session.loadUser().subscribe({ error: () => {} });
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.orgId.set(params.get('orgId') ?? '');
        this.projectId.set(params.get('projectId') ?? '');
        this.load();
      });
  }

  protected can(action: OrgAction): boolean {
    return canInOrg(this.organization()?.role, action);
  }

  protected load(): void {
    this.project.set(null);
    this.loadErrorKey.set(null);
    this.api.get(this.orgId(), this.projectId()).subscribe({
      next: (project) => this.show(project),
      error: (error: unknown) => this.loadErrorKey.set(apiErrorKey(error)),
    });
  }

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.saving()) {
      return;
    }
    const { name, description } = this.form.getRawValue();
    this.saving.set(true);
    this.saveErrorKey.set(null);
    // A blank description clears it.
    this.api
      .update(this.orgId(), this.projectId(), { name: name.trim(), description: description.trim() || null })
      .subscribe({
        next: (project) => {
          this.saving.set(false);
          this.show(project);
          this.notifier.success('projects.settings.saved');
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.saveErrorKey.set(apiErrorKey(error));
        },
      });
  }

  protected deleteProject(): void {
    const name = this.project()?.name ?? '';
    const data: ConfirmDialogData = {
      titleKey: 'projects.delete.confirmTitle',
      messageKey: 'projects.delete.confirmText',
      params: { name },
      confirmKey: 'projects.delete.submit',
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
        this.api.remove(this.orgId(), this.projectId()).subscribe({
          next: () => {
            this.notifier.success('projects.delete.done', { name });
            void this.router.navigate(['/organizations', this.orgId()]);
          },
          error: (error: unknown) => {
            this.deleting.set(false);
            this.notifier.error(apiErrorKey(error));
          },
        });
      });
  }

  private show(project: Project): void {
    this.project.set(project);
    this.form.reset({ name: project.name, description: project.description ?? '' });
  }
}
