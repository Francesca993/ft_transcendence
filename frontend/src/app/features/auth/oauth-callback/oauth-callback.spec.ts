import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { authInterceptor } from '../../../core/auth/auth-interceptor';
import { Session } from '../../../core/auth/session';
import { OAuthCallback } from './oauth-callback';

const VALID_CODE = 'a'.repeat(64);

describe('OAuthCallback', () => {
  let http: HttpTestingController;

  async function setup(code: string | null, error: string | null = null) {
    sessionStorage.clear();
    const params: Record<string, string | null> = { code, error };
    const route = {
      snapshot: { queryParamMap: { get: (name: string) => params[name] ?? null } },
    } as unknown as ActivatedRoute;
    await TestBed.configureTestingModule({
      imports: [
        OAuthCallback,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: route },
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(OAuthCallback);
    await fixture.whenStable();
    return { fixture, navigate };
  }

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  it('exchanges the code, loads the user and goes home', async () => {
    const { navigate } = await setup(VALID_CODE);

    const exchange = http.expectOne('/api/auth/oauth/exchange');
    expect(exchange.request.method).toBe('POST');
    expect(exchange.request.body).toEqual({ code: VALID_CODE });
    exchange.flush({ accessToken: 'jwt-42' });

    const me = http.expectOne('/api/users/me');
    expect(me.request.headers.get('Authorization')).toBe('Bearer jwt-42');
    me.flush({ id: '1', organizations: [] });

    expect(TestBed.inject(Session).isLoggedIn()).toBe(true);
    expect(sessionStorage.getItem('accessToken')).toBe('jwt-42');
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('tells the user the sign-in was cancelled when they denied access', async () => {
    const { fixture } = await setup(null, 'access_denied');
    http.expectNone('/api/auth/oauth/exchange');
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('auth.oauth.cancelled');
  });

  it('does not call the API when the code is malformed', async () => {
    const { fixture } = await setup('not-hex');
    http.expectNone('/api/auth/oauth/exchange');
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('auth.oauth.failed');
  });

  it('shows an error and stays logged out when the code is rejected', async () => {
    const { fixture } = await setup(VALID_CODE);
    http
      .expectOne('/api/auth/oauth/exchange')
      .flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('auth.oauth.failed');
    expect(TestBed.inject(Session).isLoggedIn()).toBe(false);
  });
});
