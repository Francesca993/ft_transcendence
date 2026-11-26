import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { authInterceptor } from './auth-interceptor';
import { Session } from './session';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpTesting: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  function setup(token: string | null): void {
    sessionStorage.clear();
    if (token) {
      sessionStorage.setItem('accessToken', token);
    }
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpTesting = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  }

  afterEach(() => {
    httpTesting.verify();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('adds the token to API requests only', () => {
    setup('abc');
    http.get('/api/users/me').subscribe();
    http.get('/i18n/it.json').subscribe();

    expect(httpTesting.expectOne('/api/users/me').request.headers.get('Authorization')).toBe(
      'Bearer abc',
    );
    expect(httpTesting.expectOne('/i18n/it.json').request.headers.has('Authorization')).toBe(false);
  });

  it('logs out and goes to the login page when the token is rejected', () => {
    setup('expired');
    http.get('/api/organizations').subscribe({ error: () => {} });
    httpTesting
      .expectOne('/api/organizations')
      .flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });

    expect(TestBed.inject(Session).isLoggedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/', expired: 1 },
    });
  });

  it('does not redirect on a 401 without token (wrong password)', () => {
    setup(null);
    http.post('/api/auth/login', {}).subscribe({ error: () => {} });
    httpTesting
      .expectOne('/api/auth/login')
      .flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });

    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not log out on other errors', () => {
    setup('abc');
    http.get('/api/organizations/x').subscribe({ error: () => {} });
    httpTesting
      .expectOne('/api/organizations/x')
      .flush({ code: 'INSUFFICIENT_ROLE' }, { status: 403, statusText: 'Forbidden' });

    expect(TestBed.inject(Session).isLoggedIn()).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });
});
