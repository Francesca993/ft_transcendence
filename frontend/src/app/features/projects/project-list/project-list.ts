import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { apiErrorKey } from '../../../core/api/api-error';
import { OrgRole, Project } from '../../../core/api/models';
import { PROJECT_DESCRIPTION_MAX, PROJECT_NAME_MAX, ProjectsApi } from '../../../core/api/projects-api';
import { canInOrg } from '../../../core/auth/permissions';
import { Notifier } from '../../../shared/ui/notifier';

// The projects card of the organization page: the list for everyone, the creation form for who may create.
@Component({
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatListModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
  selector: 'app-project-list',
  styleUrl: './project-list.scss',
  templateUrl: './project-list.html',
})
export class ProjectList {
  private readonly api = inject(ProjectsApi);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  readonly orgId = input.required<string>();
  readonly role = input<OrgRole | null>(null);

  protected readonly nameMax = PROJECT_NAME_MAX;
  protected readonly descriptionMax = PROJECT_DESCRIPTION_MAX;
  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(PROJECT_NAME_MAX)]],
    description: ['', [Validators.maxLength(PROJECT_DESCRIPTION_MAX)]],
  });

  protected readonly canCreate = computed(() => canInOrg(this.role(), 'project:create'));

  protected readonly projects = signal<Project[] | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);
  protected readonly creating = signal(false);
  protected readonly createErrorKey = signal<string | null>(null);

  constructor() {
    effect(() => {
      const orgId = this.orgId();
      untracked(() => this.load(orgId));
    });
  }

  protected load(orgId = this.orgId()): void {
    this.projects.set(null);
    this.loadErrorKey.set(null);
    this.api.list(orgId).subscribe({
      next: (projects) => this.projects.set(projects),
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
    const { name, description } = this.form.getRawValue();
    const orgId = this.orgId();
    this.creating.set(true);
    this.createErrorKey.set(null);

    this.api
      .create(orgId, { name: name.trim(), ...(description.trim() ? { description: description.trim() } : {}) })
      .subscribe({
        next: (project) => {
          this.creating.set(false);
          this.notifier.success('projects.create.done', { name: project.name });
          void this.router.navigate(['/organizations', orgId, 'projects', project.id]);
        },
        error: (error: unknown) => {
          this.creating.set(false);
          this.createErrorKey.set(apiErrorKey(error));
        },
      });
  }
}
