import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { TaskComment } from './models';

// Same limit as CreateCommentDto in the backend.
export const COMMENT_TEXT_MAX = 2000;

@Injectable({ providedIn: 'root' })
export class CommentsApi {
  private readonly http = inject(HttpClient);

  // Oldest first.
  list(orgId: string, projectId: string, taskId: string): Observable<TaskComment[]> {
    return this.http.get<TaskComment[]>(this.url(orgId, projectId, taskId));
  }

  create(orgId: string, projectId: string, taskId: string, text: string): Observable<TaskComment> {
    return this.http.post<TaskComment>(this.url(orgId, projectId, taskId), { text });
  }

  remove(orgId: string, projectId: string, taskId: string, commentId: string): Observable<void> {
    return this.http.delete<void>(`${this.url(orgId, projectId, taskId)}/${commentId}`);
  }

  private url(orgId: string, projectId: string, taskId: string): string {
    return `/api/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/comments`;
  }
}
