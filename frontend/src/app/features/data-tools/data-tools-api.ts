import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export type TransferFormat = 'json' | 'csv';

export interface ImportResult {
  projects: number;
  tasks: number;
}

// Same limit as MAX_IMPORT_BYTES in the backend.
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

@Injectable({ providedIn: 'root' })
export class DataToolsApi {
  private readonly http = inject(HttpClient);

  export(orgId: string, format: TransferFormat): Observable<Blob> {
    return this.http.get(`/api/organizations/${orgId}/export`, {
      params: { format },
      responseType: 'blob',
    });
  }

  // Emits the upload progress events and, at the end, the response.
  import(orgId: string, format: TransferFormat, file: File): Observable<HttpEvent<ImportResult>> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<ImportResult>(`/api/organizations/${orgId}/import`, body, {
      params: { format },
      reportProgress: true,
      observe: 'events',
    });
  }
}
