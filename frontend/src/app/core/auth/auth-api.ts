import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  accessToken: string;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  systemRole: 'USER' | 'ADMIN';
  preferredLanguage: string;
  createdAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  createdAt: string;
  role: 'MODERATOR' | 'MEMBER' | 'GUEST';
}

export interface Me extends User {
  organizations: OrganizationSummary[];
}

@Injectable({ providedIn: 'root' })
export class AuthApi {
  private readonly http = inject(HttpClient);

  register(body: RegisterRequest): Observable<User> {
    return this.http.post<User>('/api/auth/register', body);
  }

  login(body: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>('/api/auth/login', body);
  }

  exchangeOAuthCode(code: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>('/api/auth/oauth/exchange', { code });
  }

  me(): Observable<Me> {
    return this.http.get<Me>('/api/users/me');
  }
}
