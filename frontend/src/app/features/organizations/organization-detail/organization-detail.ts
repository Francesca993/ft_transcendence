import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { forkJoin } from 'rxjs';
import { apiErrorKey } from '../../../core/api/api-error';
import { Member, Organization, OrgRole, UserSearchResult } from '../../../core/api/models';
import { ORG_NAME_MAX, OrganizationsApi } from '../../../core/api/organizations-api';
import { USER_SEARCH_MAX, USER_SEARCH_MIN, UsersApi } from '../../../core/api/users-api';
import { canInOrg, ORG_ROLES, OrgAction } from '../../../core/auth/permissions';
import { Session } from '../../../core/auth/session';
import { Avatar } from '../../../shared/ui/avatar/avatar';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../../shared/ui/notifier';
import { ProjectList } from '../../projects/project-list/project-list';

@Component({
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
    Avatar,
    ProjectList,
  ],
  selector: 'app-organization-detail',
  styleUrl: './organization-detail.scss',
  templateUrl: './organization-detail.html',
})
export class OrganizationDetail {
  private readonly api = inject(OrganizationsApi);
  private readonly usersApi = inject(UsersApi);
  private readonly session = inject(Session);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly roles = ORG_ROLES;
  protected readonly nameMax = ORG_NAME_MAX;
  protected readonly searchMin = USER_SEARCH_MIN;
  protected readonly searchMax = USER_SEARCH_MAX;

  protected readonly renameForm = this.fb.group({
    name: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(ORG_NAME_MAX)]],
  });
  protected readonly searchForm = this.fb.group({
    q: [
      '',
      [
        Validators.required,
        Validators.pattern(/\S/),
        trimmedMinLength(USER_SEARCH_MIN),
        Validators.maxLength(USER_SEARCH_MAX),
      ],
    ],
    role: ['MEMBER' as OrgRole, [Validators.required]],
  });

  private readonly orgId = signal('');
  protected readonly organization = signal<Organization | null>(null);
  protected readonly members = signal<Member[] | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);

  protected readonly myId = computed(() => this.session.user()?.id ?? null);
  protected readonly myRole = computed<OrgRole | null>(
    () => this.members()?.find((member) => member.userId === this.myId())?.role ?? null,
  );
  protected readonly memberIds = computed(() => new Set((this.members() ?? []).map((m) => m.userId)));

  // One action at a time: buttons are disabled until the server answers.
  protected readonly working = signal(false);
  protected readonly renameErrorKey = signal<string | null>(null);

  protected readonly searching = signal(false);
  protected readonly searchErrorKey = signal<string | null>(null);
  protected readonly results = signal<UserSearchResult[] | null>(null);

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.orgId.set(params.get('orgId') ?? '');
        this.organization.set(null);
        this.members.set(null);
        this.results.set(null);
        this.searchForm.controls.q.reset('');
        this.load();
      });
  }

  protected can(action: OrgAction): boolean {
    return canInOrg(this.myRole(), action);
  }

  protected load(): void {
    const orgId = this.orgId();
    this.loadErrorKey.set(null);
    forkJoin([this.api.get(orgId), this.api.members(orgId)]).subscribe({
      next: ([organization, members]) => {
        this.organization.set(organization);
        this.members.set(members);
        this.renameForm.reset({ name: organization.name });
      },
      error: (error: unknown) => this.loadErrorKey.set(apiErrorKey(error)),
    });
  }

  protected rename(): void {
    if (this.renameForm.invalid) {
      this.renameForm.markAllAsTouched();
      return;
    }
    if (this.working()) {
      return;
    }
    this.working.set(true);
    this.renameErrorKey.set(null);
    this.api.rename(this.orgId(), this.renameForm.getRawValue().name.trim()).subscribe({
      next: (organization) => {
        this.working.set(false);
        this.organization.set(organization);
        this.renameForm.reset({ name: organization.name });
        this.refreshSession();
        this.notifier.success('organizations.settings.saved');
      },
      error: (error: unknown) => {
        this.working.set(false);
        this.renameErrorKey.set(apiErrorKey(error));
      },
    });
  }

  protected deleteOrganization(): void {
    const name = this.organization()?.name ?? '';
    this.confirm({
      titleKey: 'organizations.delete.confirmTitle',
      messageKey: 'organizations.delete.confirmText',
      params: { name },
      confirmKey: 'organizations.delete.submit',
      danger: true,
    }, () => {
      this.working.set(true);
      this.api.remove(this.orgId()).subscribe({
        next: () => {
          this.working.set(false);
          this.refreshSession();
          this.notifier.success('organizations.delete.done', { name });
          void this.router.navigate(['/organizations']);
        },
        error: (error: unknown) => this.failed(error),
      });
    });
  }

  protected search(): void {
    const control = this.searchForm.controls.q;
    if (control.invalid) {
      control.markAsTouched();
      return;
    }
    this.searching.set(true);
    this.searchErrorKey.set(null);
    this.usersApi.searchUsers(control.value.trim()).subscribe({
      next: (users) => {
        this.searching.set(false);
        this.results.set(users);
      },
      error: (error: unknown) => {
        this.searching.set(false);
        this.results.set(null);
        this.searchErrorKey.set(apiErrorKey(error));
      },
    });
  }

  protected addMember(user: UserSearchResult): void {
    if (this.working()) {
      return;
    }
    this.working.set(true);
    this.api.addMember(this.orgId(), user.id, this.searchForm.controls.role.value).subscribe({
      next: () => {
        this.notifier.success('organizations.add.added', { name: user.displayName });
        this.reloadMembers();
      },
      error: (error: unknown) => this.failed(error),
    });
  }

  protected changeRole(member: Member, role: OrgRole): void {
    if (role === member.role || this.working()) {
      return;
    }
    this.working.set(true);
    this.api.changeRole(this.orgId(), member.userId, role).subscribe({
      next: () => {
        this.notifier.success('organizations.members.roleChanged', { name: member.displayName });
        if (member.userId === this.myId()) {
          this.refreshSession();
        }
        this.reloadMembers();
      },
      // Reloading puts the select back on the role the server kept.
      error: (error: unknown) => this.failed(error),
    });
  }

  protected removeMember(member: Member): void {
    const self = member.userId === this.myId();
    this.confirm({
      titleKey: self ? 'organizations.members.leaveTitle' : 'organizations.members.removeTitle',
      messageKey: self ? 'organizations.members.leaveText' : 'organizations.members.removeText',
      params: { name: member.displayName, org: this.organization()?.name ?? '' },
      confirmKey: self ? 'organizations.members.leave' : 'organizations.members.remove',
      danger: true,
    }, () => {
      this.working.set(true);
      this.api.removeMember(this.orgId(), member.userId).subscribe({
        next: () => {
          this.notifier.success('organizations.members.removed', { name: member.displayName });
          if (self) {
            this.working.set(false);
            this.refreshSession();
            void this.router.navigate(['/organizations']);
          } else {
            this.reloadMembers();
          }
        },
        error: (error: unknown) => this.failed(error),
      });
    });
  }

  private reloadMembers(): void {
    this.api.members(this.orgId()).subscribe({
      next: (members) => {
        this.working.set(false);
        this.members.set(members);
      },
      error: (error: unknown) => {
        this.working.set(false);
        this.loadErrorKey.set(apiErrorKey(error));
      },
    });
  }

  private failed(error: unknown): void {
    this.notifier.error(apiErrorKey(error));
    this.reloadMembers();
  }

  private confirm(data: ConfirmDialogData, action: () => void): void {
    this.dialog
      .open(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((confirmed) => {
        if (confirmed === true) {
          action();
        }
      });
  }

  // The header and the other pages read the organizations of the user from the session.
  private refreshSession(): void {
    this.session.loadUser().subscribe({ error: () => {} });
  }
}

// The backend trims the text before checking its length.
function trimmedMinLength(min: number): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null =>
    String(control.value ?? '').trim().length >= min ? null : { minlength: { requiredLength: min } };
}
