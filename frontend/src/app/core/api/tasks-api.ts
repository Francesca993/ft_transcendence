import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Task, TaskStatus } from './models';

export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX = 5000;
export const TASK_STATUSES: readonly TaskStatus[] = ['TODO', 'IN_PROGRESS', 'DONE'];

export interface CreateTaskRequest {
  title: string;
  description?: string;
  dueDate?: string;
  assigneeId?: string;
  status?: TaskStatus;
}

export interface MoveTaskRequest {
  version: number;
  status: TaskStatus;
  position: number;
}

export interface UpdateTaskRequest {
  version: number;
  title?: string;
  description?: string | null;
  dueDate?: string | null;
  assigneeId?: string | null;
}

@Injectable({ providedIn: 'root' })
export class TasksApi {
  private readonly http = inject(HttpClient);

  list(orgId: string, projectId: string): Observable<Task[]> {
    return this.http.get<Task[]>(this.url(orgId, projectId));
  }

  create(orgId: string, projectId: string, body: CreateTaskRequest): Observable<Task> {
    return this.http.post<Task>(this.url(orgId, projectId), body);
  }

  get(orgId: string, projectId: string, taskId: string): Observable<Task> {
    return this.http.get<Task>(`${this.url(orgId, projectId)}/${taskId}`);
  }

  update(
    orgId: string,
    projectId: string,
    taskId: string,
    body: UpdateTaskRequest,
  ): Observable<Task> {
    return this.http.patch<Task>(`${this.url(orgId, projectId)}/${taskId}`, body);
  }

  remove(orgId: string, projectId: string, taskId: string): Observable<void> {
    return this.http.delete<void>(`${this.url(orgId, projectId)}/${taskId}`);
  }

  move(orgId: string, projectId: string, taskId: string, body: MoveTaskRequest): Observable<Task> {
    return this.http.patch<Task>(`${this.url(orgId, projectId)}/${taskId}/move`, body);
  }

  private url(orgId: string, projectId: string): string {
    return `/api/organizations/${orgId}/projects/${projectId}/tasks`;
  }
}
