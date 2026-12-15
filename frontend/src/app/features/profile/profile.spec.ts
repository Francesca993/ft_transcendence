import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { of } from 'rxjs';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { Session } from '../../core/auth/session';
import { Me } from '../../core/api/models';
import { Notifier } from '../../shared/ui/notifier';
import { Profile } from './profile';
import { BrowserLocation } from '../../core/auth/browser-location';

const ME: Me = {
  id: 'u1',
  email: 'ada@test.dev',
  displayName: 'Ada',
  avatarUrl: 'default.png',
  systemRole: 'USER',
  preferredLanguage: 'it',
  createdAt: '2026-01-01T00:00:00.000Z',
  organizations: [],
};

describe('Profile', () => {
  let fixture: ComponentFixture<Profile>;
  let http: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    sessionStorage.setItem('accessToken', 'abc');
    await TestBed.configureTestingModule({
      imports: [
        Profile,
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

    http = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Notifier), 'success').mockImplementation(() => undefined);
    fixture = TestBed.createComponent(Profile);
    el = fixture.nativeElement;
    http.expectOne('/api/users/me').flush(ME);
    await fixture.whenStable();
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  function displayNameInput(): HTMLInputElement {
    return el.querySelector<HTMLInputElement>('input[formcontrolname="displayName"]')!;
  }

  function chooseFile(file: File): void {
    const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  it('opens the 42 page returned by the server to link the account', async () => {
    const assign = vi.spyOn(TestBed.inject(BrowserLocation), 'assign').mockImplementation(() => {});
    const button = [...el.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('profile.oauth.link'),
    )!;
    button.click();
    const req = http.expectOne('/api/auth/oauth/42/link');
    expect(req.request.method).toBe('POST');
    req.flush({ authorizationUrl: 'https://api.intra.42.fr/oauth/authorize?state=s' });
    await fixture.whenStable();

    expect(assign).toHaveBeenCalledWith('https://api.intra.42.fr/oauth/authorize?state=s');
    expect(button.disabled).toBe(true);
  });

  it('shows the data loaded from the server', () => {
    expect(el.textContent).toContain('ada@test.dev');
    expect(displayNameInput().value).toBe('Ada');
    expect(el.querySelector('app-avatar img')?.getAttribute('src')).toBe(
      '/api/users/u1/avatar?v=default.png',
    );
  });

  it('does not call the API when the name is empty', async () => {
    const input = displayNameInput();
    input.value = '   ';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    http.expectNone('/api/users/me');
  });

  it('saves the name and the language', async () => {
    const input = displayNameInput();
    input.value = '  Ada Lovelace ';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    const request = http.expectOne('/api/users/me');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ displayName: 'Ada Lovelace', preferredLanguage: 'it' });
    // PATCH answers with the user without the organizations.
    const { organizations: _organizations, ...user } = ME;
    request.flush({ ...user, displayName: 'Ada Lovelace' });

    const saved = TestBed.inject(Session).user();
    expect(saved?.displayName).toBe('Ada Lovelace');
    expect(saved?.organizations).toEqual([]);
  });

  it('refuses a file that is not PNG or JPEG without calling the API', async () => {
    chooseFile(new File(['x'], 'notes.pdf', { type: 'application/pdf' }));
    await fixture.whenStable();
    http.expectNone('/api/users/me/avatar');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('profile.avatar.wrongType');
  });

  it('refuses a file larger than 2 MB without calling the API', async () => {
    chooseFile(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' }));
    await fixture.whenStable();
    http.expectNone('/api/users/me/avatar');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('profile.avatar.tooBig');
  });

  it('uploads the avatar and shows the new picture', async () => {
    chooseFile(new File(['png'], 'me.png', { type: 'image/png' }));
    const request = http.expectOne('/api/users/me/avatar');
    expect(request.request.method).toBe('POST');
    expect((request.request.body as FormData).get('file')).toBeInstanceOf(File);
    request.flush({ avatarUrl: 'new.png' });
    await fixture.whenStable();

    expect(TestBed.inject(Session).user()?.avatarUrl).toBe('new.png');
    expect(el.querySelector('app-avatar img')?.getAttribute('src')).toBe(
      '/api/users/u1/avatar?v=new.png',
    );
  });

  it('does not delete the account when the dialog is cancelled', () => {
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({
      afterClosed: () => of(false),
    } as MatDialogRef<unknown>);
    el.querySelector<HTMLButtonElement>('button.danger')!.click();
    http.expectNone('/api/users/me');
  });

  it('deletes the account after confirmation, logs out and goes home', () => {
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({
      afterClosed: () => of(true),
    } as MatDialogRef<unknown>);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    el.querySelector<HTMLButtonElement>('button.danger')!.click();
    const request = http.expectOne('/api/users/me');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(TestBed.inject(Session).isLoggedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/']);
  });

  it('explains why the last moderator cannot delete the account', async () => {
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({
      afterClosed: () => of(true),
    } as MatDialogRef<unknown>);

    el.querySelector<HTMLButtonElement>('button.danger')!.click();
    http
      .expectOne('/api/users/me')
      .flush({ code: 'LAST_MODERATOR' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'profile.delete.lastModerator',
    );
    expect(TestBed.inject(Session).isLoggedIn()).toBe(true);
  });
});

describe('Profile, back from linking 42', () => {
  async function open(result: string) {
    sessionStorage.setItem('accessToken', 'abc');
    const route = {
      snapshot: { queryParamMap: convertToParamMap({ oauth_link: result }) },
    } as unknown as ActivatedRoute;
    await TestBed.configureTestingModule({
      imports: [
        Profile,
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
    const http = TestBed.inject(HttpTestingController);
    const success = vi
      .spyOn(TestBed.inject(Notifier), 'success')
      .mockImplementation(() => undefined);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Profile);
    http.expectOne('/api/users/me').flush(ME);
    await fixture.whenStable();
    http.verify();
    return { el: fixture.nativeElement as HTMLElement, success, navigate };
  }

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('confirms the link and cleans the address', async () => {
    const { el, success, navigate } = await open('success');
    expect(success).toHaveBeenCalledWith('profile.oauth.linked');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: {}, replaceUrl: true }),
    );
  });

  it('explains why the link was refused', async () => {
    const { el, success } = await open('OAUTH_IDENTITY_ALREADY_LINKED');
    expect(success).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'errors.OAUTH_IDENTITY_ALREADY_LINKED',
    );
  });
});
