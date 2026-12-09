import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { DomSanitizer } from '@angular/platform-browser';
import { TranslocoPipe } from '@jsverse/transloco';
import { apiErrorKey } from '../../../core/api/api-error';
import { AttachmentsApi } from '../../../core/api/attachments-api';
import { TaskAttachment } from '../../../core/api/models';

export interface AttachmentPreviewData {
  orgId: string;
  projectId: string;
  taskId: string;
  attachment: TaskAttachment;
}

@Component({
  imports: [MatButtonModule, MatDialogModule, MatIconModule, MatProgressBarModule, TranslocoPipe],
  selector: 'app-attachment-preview',
  styleUrl: './attachment-preview.scss',
  templateUrl: './attachment-preview.html',
})
export class AttachmentPreview {
  protected readonly data = inject<AttachmentPreviewData>(MAT_DIALOG_DATA);
  private readonly api = inject(AttachmentsApi);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly isPdf = this.data.attachment.mimeType === 'application/pdf';
  protected readonly url = signal<string | null>(null);
  protected readonly frameUrl = computed(() => {
    const url = this.url();
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
  });
  protected readonly errorKey = signal<string | null>(null);

  constructor() {
    const { orgId, projectId, taskId, attachment } = this.data;
    const request = this.api.content(orgId, projectId, taskId, attachment.id).subscribe({
      next: (blob) =>
        this.url.set(URL.createObjectURL(new Blob([blob], { type: attachment.mimeType }))),
      error: (error: unknown) => this.errorKey.set(apiErrorKey(error)),
    });
    inject(DestroyRef).onDestroy(() => {
      request.unsubscribe();
      const url = this.url();
      if (url) {
        URL.revokeObjectURL(url);
      }
    });
  }
}
