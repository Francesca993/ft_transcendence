import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Me, User } from '../api/models';

export type { Me, OrganizationSummary, User } from '../api/models';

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

export interface OAuthLinkResponse {
  authorizationUrl: string;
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

  linkFortyTwo(): Observable<OAuthLinkResponse> {
    return this.http.post<OAuthLinkResponse>('/api/auth/oauth/42/link', {});
  }

  me(): Observable<Me> {
    return this.http.get<Me>('/api/users/me');
  }
}
