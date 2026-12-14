import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Register } from './register';

describe('Register', () => {
  let fixture: ComponentFixture<Register>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        Register,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Register);
    http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  function fill(displayName: string, email: string, password: string): void {
    const el: HTMLElement = fixture.nativeElement;
    const set = (name: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(`input[formcontrolname="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    set('displayName', displayName);
    set('email', email);
    set('password', password);
  }

  function submit(): void {
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button[type="submit"]')!
      .click();
  }

  it('should create', () => {
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('does not call the API when the form is invalid', () => {
    fill('', 'not-an-email', 'short');
    submit();
    http.expectNone('/api/auth/register');
  });

  it('does not call the API for an email without a domain extension', () => {
    fill('Mario', 'mario@example', 'una-password-lunga-123');
    submit();
    http.expectNone('/api/auth/register');
  });

  it('sends the data and goes to /login after a successful registration', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fill('Mario', 'mario@example.com', 'una-password-lunga-123');
    submit();

    const req = http.expectOne('/api/auth/register');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      displayName: 'Mario',
      email: 'mario@example.com',
      password: 'una-password-lunga-123',
    });
    req.flush({ id: '1' }, { status: 201, statusText: 'Created' });

    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { registered: 1 } });
  });

  it('shows the backend error code when the email is already registered', async () => {
    fill('Mario', 'mario@example.com', 'una-password-lunga-123');
    submit();
    http
      .expectOne('/api/auth/register')
      .flush({ code: 'EMAIL_ALREADY_EXISTS' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('errors.EMAIL_ALREADY_EXISTS');
  });

  it('offers sign up with 42 and Google as full page links to the backend', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('a.oauth-42')?.getAttribute('href')).toBe('/api/auth/oauth/42');
    expect(el.querySelector('a.oauth-google')?.getAttribute('href')).toBe(
      '/api/auth/oauth/google',
    );
  });
});
