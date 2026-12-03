import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Member, Membership, Organization, OrganizationSummary, OrgRole } from './models';

// Same limit as OrganizationInputDto in the backend.
export const ORG_NAME_MAX = 80;

@Injectable({ providedIn: 'root' })
export class OrganizationsApi {
  private readonly http = inject(HttpClient);

  // The organizations of the current user, with their role in each.
  list(): Observable<OrganizationSummary[]> {
    return this.http.get<OrganizationSummary[]>('/api/organizations');
  }

  // The creator becomes the MODERATOR.
  create(name: string): Observable<Organization> {
    return this.http.post<Organization>('/api/organizations', { name });
  }

  get(orgId: string): Observable<Organization> {
    return this.http.get<Organization>(`/api/organizations/${orgId}`);
  }

  rename(orgId: string, name: string): Observable<Organization> {
    return this.http.patch<Organization>(`/api/organizations/${orgId}`, { name });
  }

  remove(orgId: string): Observable<void> {
    return this.http.delete<void>(`/api/organizations/${orgId}`);
  }

  members(orgId: string): Observable<Member[]> {
    return this.http.get<Member[]>(`/api/organizations/${orgId}/members`);
  }

  addMember(orgId: string, userId: string, role: OrgRole): Observable<Membership> {
    return this.http.post<Membership>(`/api/organizations/${orgId}/members`, { userId, role });
  }

  changeRole(orgId: string, userId: string, role: OrgRole): Observable<Membership> {
    return this.http.patch<Membership>(`/api/organizations/${orgId}/members/${userId}`, { role });
  }

  removeMember(orgId: string, userId: string): Observable<void> {
    return this.http.delete<void>(`/api/organizations/${orgId}/members/${userId}`);
  }
}
