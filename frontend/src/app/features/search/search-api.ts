import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Page, Task } from '../../core/api/models';
import { SearchRequest } from './search-params';

@Injectable({ providedIn: 'root' })
export class SearchApi {
  private readonly http = inject(HttpClient);

  tasks(orgId: string, query: SearchRequest): Observable<Page<Task>> {
    const params: Record<string, string> = {};
    for (const key of Object.keys(query) as (keyof SearchRequest)[]) {
      const value = query[key];
      if (value !== undefined) params[key] = String(value);
    }
    return this.http.get<Page<Task>>(`/api/organizations/${orgId}/search/tasks`, { params });
  }
}
