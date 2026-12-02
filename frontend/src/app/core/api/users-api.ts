import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { User } from './models';

export interface UpdateProfileRequest {
  displayName?: string;
  preferredLanguage?: string;
}

export interface AvatarResponse {
  avatarUrl: string;
}

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const AVATAR_TYPES: readonly string[] = ['image/png', 'image/jpeg'];

@Injectable({ providedIn: 'root' })
export class UsersApi {
  private readonly http = inject(HttpClient);

  updateMe(body: UpdateProfileRequest): Observable<User> {
    return this.http.patch<User>('/api/users/me', body);
  }

  uploadAvatar(file: File): Observable<HttpEvent<AvatarResponse>> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<AvatarResponse>('/api/users/me/avatar', body, {
      reportProgress: true,
      observe: 'events',
    });
  }

  deleteMe(): Observable<void> {
    return this.http.delete<void>('/api/users/me');
  }
}
