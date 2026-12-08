import { HttpEventType } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter, merge, Subscription } from 'rxjs';
import { apiErrorKey } from '../../../core/api/api-error';
import {
  ATTACHMENT_ACCEPT,
  ATTACHMENTS_PER_TASK_MAX,
  AttachmentsApi,
  attachmentProblem,
} from '../../../core/api/attachments-api';
import { OrgRole, TaskAttachment } from '../../../core/api/models';
import { canInOrg } from '../../../core/auth/permissions';
import { Session } from '../../../core/auth/session';
import { activeLang } from '../../../core/i18n/language';
import { Realtime } from '../../../core/realtime/realtime';
import { LocalDatePipe } from '../../../shared/pipes/local-date-pipe';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../../shared/ui/notifier';
import { AttachmentPreview, AttachmentPreviewData } from '../attachment-preview/attachment-preview';

export function fileSize(bytes: number, lang: string): string {
  const [value, unit] =
    bytes >= 1024 * 1024
      ? [bytes / (1024 * 1024), 'megabyte']
      : bytes >= 1024
        ? [bytes / 1024, 'kilobyte']
        : [bytes, 'byte'];
  return new Intl.NumberFormat(lang, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(value);
}

function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

@Component({
  imports: [
    LocalDatePipe,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
  selector: 'app-task-attachments',
  styleUrl: './task-attachments.scss',
  templateUrl: './task-attachments.html',
})
export class TaskAttachments {
  private readonly api = inject(AttachmentsApi);
  private readonly session = inject(Session);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  private readonly realtime = inject(Realtime);
  private listGen = 0;
  private upload: Subscription | null = null;

  readonly orgId = input.required<string>();
  readonly projectId = input.required<string>();
  readonly taskId = input.required<string>();
  readonly role = input<OrgRole | null>(null);

  protected readonly lang = activeLang();
  protected readonly accept = ATTACHMENT_ACCEPT;
  protected readonly maxCount = ATTACHMENTS_PER_TASK_MAX;
  protected readonly fileSize = fileSize;

  protected readonly attachments = signal<TaskAttachment[] | null>(null);
  protected readonly loadErrorKey = signal<string | null>(null);
  protected readonly uploading = signal<string | null>(null);
  protected readonly progress = signal(0);
  protected readonly uploadErrorKey = signal<string | null>(null);

  protected readonly canUpload = computed(() => canInOrg(this.role(), 'attachment:create'));
  protected readonly full = computed(
    () => (this.attachments()?.length ?? 0) >= ATTACHMENTS_PER_TASK_MAX,
  );

  constructor() {
    effect(() => {
      const ids = [this.orgId(), this.projectId(), this.taskId()] as const;
      untracked(() => this.load(...ids));
    });
    merge(
      this.realtime.attachments.pipe(filter((event) => event.taskId === this.taskId())),
      this.realtime.boardReady.pipe(filter((projectId) => projectId === this.projectId())),
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.refresh());
  }

  protected isImage(attachment: TaskAttachment): boolean {
    return attachment.mimeType.startsWith('image/');
  }

  protected canDelete(attachment: TaskAttachment): boolean {
    const role = this.role();
    if (canInOrg(role, 'attachment:delete')) {
      return true;
    }
    const mine = attachment.uploader != null && attachment.uploader.id === this.session.user()?.id;
    return mine && canInOrg(role, 'attachment:delete-own');
  }

  protected load(orgId = this.orgId(), projectId = this.projectId(), taskId = this.taskId()): void {
    this.attachments.set(null);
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
      next: (attachments) => {
        if (gen !== this.listGen) return;
        this.attachments.set(attachments);
        this.loadErrorKey.set(null);
      },
      error: (error: unknown) => {
        if (gen !== this.listGen) return;
        if (this.attachments()) this.notifier.error(apiErrorKey(error));
        else this.loadErrorKey.set(apiErrorKey(error));
      },
    });
  }

  protected pick(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.uploading() !== null) {
      return;
    }
    const problem = attachmentProblem(file);
    this.uploadErrorKey.set(problem);
    if (problem) {
      return;
    }
    this.send(file);
  }

  private send(file: File): void {
    this.uploading.set(file.name);
    this.progress.set(0);
    this.upload = this.api.upload(this.orgId(), this.projectId(), this.taskId(), file).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.progress.set(Math.round((100 * event.loaded) / event.total));
        } else if (event.type === HttpEventType.Response) {
          this.stopUpload();
          const added = event.body;
          if (added) {
            this.attachments.update((attachments) =>
              attachments?.some((other) => other.id === added.id)
                ? attachments
                : [...(attachments ?? []), added],
            );
            this.notifier.success('tasks.attachments.uploaded', { name: added.fileName });
          }
        }
      },
      error: (error: unknown) => {
        this.stopUpload();
        this.uploadErrorKey.set(apiErrorKey(error));
      },
    });
  }

  protected cancelUpload(): void {
    this.upload?.unsubscribe();
    this.stopUpload();
  }

  private stopUpload(): void {
    this.upload = null;
    this.uploading.set(null);
  }

  protected preview(attachment: TaskAttachment): void {
    const data: AttachmentPreviewData = {
      orgId: this.orgId(),
      projectId: this.projectId(),
      taskId: this.taskId(),
      attachment,
    };
    this.dialog.open(AttachmentPreview, { data, width: '960px', maxWidth: '95vw' });
  }

  protected download(attachment: TaskAttachment): void {
    this.api.content(this.orgId(), this.projectId(), this.taskId(), attachment.id).subscribe({
      next: (blob) => saveFile(blob, attachment.fileName),
      error: (error: unknown) => this.notifier.error(apiErrorKey(error)),
    });
  }

  protected remove(attachment: TaskAttachment): void {
    const data: ConfirmDialogData = {
      titleKey: 'tasks.attachments.confirmTitle',
      messageKey: 'tasks.attachments.confirmText',
      params: { name: attachment.fileName },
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
        this.api.remove(this.orgId(), this.projectId(), this.taskId(), attachment.id).subscribe({
          next: () => {
            this.attachments.update(
              (attachments) => attachments?.filter((other) => other.id !== attachment.id) ?? null,
            );
            this.notifier.success('tasks.attachments.deleted', { name: attachment.fileName });
          },
          error: (error: unknown) => this.notifier.error(apiErrorKey(error)),
        });
      });
  }
}
