import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Page, SystemRole, User } from './models';

export interface UpdateUserRequest {
  displayName?: string;
  systemRole?: SystemRole;
}

@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);

  users(page: number, pageSize: number, q = ''): Observable<Page<User>> {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (q) {
      params = params.set('q', q);
    }
    return this.http.get<Page<User>>('/api/admin/users', { params });
  }

  updateUser(userId: string, body: UpdateUserRequest): Observable<User> {
    return this.http.patch<User>(`/api/admin/users/${userId}`, body);
  }

  deleteUser(userId: string): Observable<void> {
    return this.http.delete<void>(`/api/admin/users/${userId}`);
  }
}
