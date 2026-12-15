import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { firstValueFrom, Observable } from 'rxjs';
import { adminGuard } from './admin.guard';
import { Session } from './session';

describe('adminGuard', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.setItem('accessToken', 'abc');
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function run() {
    return TestBed.runInInjectionContext(() =>
      adminGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );
  }

  function loadUser(systemRole: string) {
    TestBed.inject(Session).loadUser().subscribe();
    http.expectOne('/api/users/me').flush({ id: 'u1', systemRole });
  }

  it('lets an admin through', () => {
    loadUser('ADMIN');
    expect(run()).toBe(true);
  });

  it('sends everybody else to the home page', () => {
    loadUser('USER');
    expect((run() as UrlTree).toString()).toBe('/');
  });

  it('reads the profile first when it is missing', async () => {
    const result = firstValueFrom(run() as Observable<boolean | UrlTree>);
    http.expectOne('/api/users/me').flush({ id: 'u1', systemRole: 'ADMIN' });
    expect(await result).toBe(true);
  });

  it('sends to the home page when the profile cannot be read', async () => {
    const result = firstValueFrom(run() as Observable<boolean | UrlTree>);
    http.expectOne('/api/users/me').flush(null, { status: 500, statusText: 'Error' });
    expect((await result).toString()).toBe('/');
  });
});
