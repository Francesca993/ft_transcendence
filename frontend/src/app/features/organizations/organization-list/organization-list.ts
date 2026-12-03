import { Component, inject, signal } from '@angular/core';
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
import { OrganizationSummary } from '../../../core/api/models';
import { ORG_NAME_MAX, OrganizationsApi } from '../../../core/api/organizations-api';
import { Session } from '../../../core/auth/session';
import { Notifier } from '../../../shared/ui/notifier';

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
  selector: 'app-organization-list',
  styleUrl: './organization-list.scss',
  templateUrl: './organization-list.html',
})
export class OrganizationList {
  private readonly api = inject(OrganizationsApi);
  private readonly session = inject(Session);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);

  protected readonly nameMax = ORG_NAME_MAX;
  protected readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(ORG_NAME_MAX)]],
  });

  protected readonly organizations = signal<OrganizationSummary[] | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);

  protected readonly creating = signal(false);
  protected readonly createErrorKey = signal<string | null>(null);

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loadErrorKey.set(null);
    this.api.list().subscribe({
      next: (organizations) => this.organizations.set(organizations),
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

    this.api.create(this.form.getRawValue().name.trim()).subscribe({
      next: (organization) => {
        this.creating.set(false);
        // The other pages read the organizations of the user from the session.
        this.session.loadUser().subscribe({ error: () => {} });
        this.notifier.success('organizations.create.done', { name: organization.name });
        void this.router.navigate(['/organizations', organization.id]);
      },
      error: (error: unknown) => {
        this.creating.set(false);
        this.createErrorKey.set(apiErrorKey(error));
      },
    });
  }
}
