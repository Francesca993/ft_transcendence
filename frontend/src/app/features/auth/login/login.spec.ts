import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { authInterceptor } from '../../../core/auth/auth-interceptor';
import { Login } from './login';

describe('Login', () => {
  let fixture: ComponentFixture<Login>;
  let http: HttpTestingController;

  beforeEach(async () => {
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [
        Login,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Login);
    http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  function fill(email: string, password: string): void {
    const el: HTMLElement = fixture.nativeElement;
    const set = (name: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(`input[formcontrolname="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('email', email);
    set('password', password);
  }

  function submit(): void {
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button[type="submit"]')!
      .click();
  }

  it('does not call the API when the form is invalid', () => {
    fill('not-an-email', '');
    submit();
    http.expectNone('/api/auth/login');
  });

  it('logs in, loads the profile with the token and goes home', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fill('mario@example.com', 'una-password-lunga-123');
    submit();

    const login = http.expectOne('/api/auth/login');
    expect(login.request.body).toEqual({
      email: 'mario@example.com',
      password: 'una-password-lunga-123',
    });
    login.flush({ accessToken: 'abc' });
    const me = http.expectOne('/api/users/me');
    expect(me.request.headers.get('Authorization')).toBe('Bearer abc');
    me.flush({ id: '1', organizations: [] });

    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('shows the error when credentials are wrong', async () => {
    fill('mario@example.com', 'sbagliata');
    submit();
    http
      .expectOne('/api/auth/login')
      .flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('errors.UNAUTHORIZED');
  });

  it('offers the 42 and Google logins as full page links to the backend', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('a.oauth-42')?.getAttribute('href')).toBe('/api/auth/oauth/42');
    expect(el.querySelector('a.oauth-google')?.getAttribute('href')).toBe(
      '/api/auth/oauth/google',
    );
  });
});
