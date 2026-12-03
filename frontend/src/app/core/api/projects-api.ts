import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Project } from './models';

// Same limits as CreateProjectDto and UpdateProjectDto in the backend.
export const PROJECT_NAME_MAX = 80;
export const PROJECT_DESCRIPTION_MAX = 2000;

export interface CreateProjectRequest {
  name: string;
  description?: string;
}

// A missing field stays as it is; `description: null` clears the description.
export interface UpdateProjectRequest {
  name?: string;
  description?: string | null;
}

@Injectable({ providedIn: 'root' })
export class ProjectsApi {
  private readonly http = inject(HttpClient);

  list(orgId: string): Observable<Project[]> {
    return this.http.get<Project[]>(`/api/organizations/${orgId}/projects`);
  }

  create(orgId: string, body: CreateProjectRequest): Observable<Project> {
    return this.http.post<Project>(`/api/organizations/${orgId}/projects`, body);
  }

  get(orgId: string, projectId: string): Observable<Project> {
    return this.http.get<Project>(`/api/organizations/${orgId}/projects/${projectId}`);
  }

  update(orgId: string, projectId: string, body: UpdateProjectRequest): Observable<Project> {
    return this.http.patch<Project>(`/api/organizations/${orgId}/projects/${projectId}`, body);
  }

  remove(orgId: string, projectId: string): Observable<void> {
    return this.http.delete<void>(`/api/organizations/${orgId}/projects/${projectId}`);
  }
}
