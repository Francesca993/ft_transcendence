import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { TaskAttachment } from './models';

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENTS_PER_TASK_MAX = 20;
export const ATTACHMENT_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
];

export const ATTACHMENT_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.pdf';
export function attachmentProblem(file: File): string | null {
  if (!ATTACHMENT_TYPES.includes(file.type)) {
    return 'errors.ATTACHMENT_TYPE_NOT_ALLOWED';
  }
  if (file.size > ATTACHMENT_MAX_BYTES) {
    return 'errors.ATTACHMENT_TOO_LARGE';
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class AttachmentsApi {
  private readonly http = inject(HttpClient);

  list(orgId: string, projectId: string, taskId: string): Observable<TaskAttachment[]> {
    return this.http.get<TaskAttachment[]>(this.url(orgId, projectId, taskId));
  }

  upload(
    orgId: string,
    projectId: string,
    taskId: string,
    file: File,
  ): Observable<HttpEvent<TaskAttachment>> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<TaskAttachment>(this.url(orgId, projectId, taskId), body, {
      reportProgress: true,
      observe: 'events',
    });
  }

  content(
    orgId: string,
    projectId: string,
    taskId: string,
    attachmentId: string,
  ): Observable<Blob> {
    return this.http.get(`${this.url(orgId, projectId, taskId)}/${attachmentId}/content`, {
      responseType: 'blob',
    });
  }

  remove(orgId: string, projectId: string, taskId: string, attachmentId: string): Observable<void> {
    return this.http.delete<void>(`${this.url(orgId, projectId, taskId)}/${attachmentId}`);
  }

  private url(orgId: string, projectId: string, taskId: string): string {
    return `/api/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/attachments`;
  }
}
