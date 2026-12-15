import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminApi } from './admin-api';

describe('AdminApi', () => {
  let api: AdminApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(AdminApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists a page of users, with the text only when there is one', () => {
    api.users(2, 20).subscribe();
    expect(http.expectOne('/api/admin/users?page=2&pageSize=20').request.method).toBe('GET');

    api.users(1, 20, 'ada').subscribe();
    http.expectOne('/api/admin/users?page=1&pageSize=20&q=ada');
  });

  it('updates and deletes a user', () => {
    api.updateUser('u2', { systemRole: 'ADMIN' }).subscribe();
    const patch = http.expectOne('/api/admin/users/u2');
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ systemRole: 'ADMIN' });

    api.deleteUser('u2').subscribe();
    expect(http.expectOne('/api/admin/users/u2').request.method).toBe('DELETE');
  });
});
