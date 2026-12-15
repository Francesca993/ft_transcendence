import { Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AdminApi, UpdateUserRequest } from '../../../core/api/admin-api';
import { apiErrorKey } from '../../../core/api/api-error';
import { User } from '../../../core/api/models';
import { SYSTEM_ROLES } from '../../../core/auth/permissions';

export interface UserEditData {
  user: User;
   self: boolean;
}

@Component({
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  selector: 'app-user-edit-dialog',
  styleUrl: './user-edit-dialog.scss',
  templateUrl: './user-edit-dialog.html',
})
export class UserEditDialog {
  protected readonly data = inject<UserEditData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<UserEditDialog, User>>(MatDialogRef);
  private readonly api = inject(AdminApi);

  protected readonly roles = SYSTEM_ROLES;
  protected readonly form = inject(NonNullableFormBuilder).group({
    displayName: [
      this.data.user.displayName,
      [Validators.required, Validators.pattern(/\S/), Validators.maxLength(80)],
    ],
    systemRole: [{ value: this.data.user.systemRole, disabled: this.data.self }],
  });
  protected readonly saving = signal(false);
  protected readonly errorKey = signal<string | null>(null);

  protected save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const changes = this.changes();
    if (Object.keys(changes).length === 0) {
      this.dialogRef.close();
      return;
    }
    this.saving.set(true);
    this.errorKey.set(null);
    this.api.updateUser(this.data.user.id, changes).subscribe({
      next: (user) => this.dialogRef.close(user),
      error: (error: unknown) => {
        this.saving.set(false);
        this.errorKey.set(apiErrorKey(error));
      },
    });
  }

  private changes(): UpdateUserRequest {
    const { user, self } = this.data;
    const { displayName, systemRole } = this.form.getRawValue();
    const name = displayName.trim();
    return {
      ...(name !== user.displayName && { displayName: name }),
      ...(!self && systemRole !== user.systemRole && { systemRole }),
    };
  }
}
