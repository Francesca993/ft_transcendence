import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { Session } from './session';

describe('Session', () => {
  let http: HttpTestingController;

  function setup(token: string | null): Session {
    sessionStorage.clear();
    if (token) {
      sessionStorage.setItem('accessToken', token);
    }
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(Session);
  }

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  it('does nothing on restore when there is no token', async () => {
    const session = setup(null);
    expect(await firstValueFrom(session.restore())).toBeNull();
    expect(session.isLoggedIn()).toBe(false);
  });

  it('loads the user on restore when a token is saved', async () => {
    const session = setup('abc');
    const result = firstValueFrom(session.restore());
    http.expectOne('/api/users/me').flush({ id: '1', displayName: 'Ada', organizations: [] });
    await result;
    expect(session.user()?.displayName).toBe('Ada');
    expect(session.isLoggedIn()).toBe(true);
  });

  it('logs out on restore when the token is rejected', async () => {
    const session = setup('expired');
    const result = firstValueFrom(session.restore());
    http
      .expectOne('/api/users/me')
      .flush({ code: 'UNAUTHORIZED' }, { status: 401, statusText: 'Unauthorized' });
    expect(await result).toBeNull();
    expect(session.isLoggedIn()).toBe(false);
    expect(sessionStorage.getItem('accessToken')).toBeNull();
  });

  it('logs out on restore when the account was deleted', async () => {
    const session = setup('abc');
    const result = firstValueFrom(session.restore());
    http
      .expectOne('/api/users/me')
      .flush({ code: 'NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    expect(await result).toBeNull();
    expect(session.isLoggedIn()).toBe(false);
  });

  it('keeps the token when the server cannot be reached', async () => {
    const session = setup('abc');
    const result = firstValueFrom(session.restore());
    http.expectOne('/api/users/me').error(new ProgressEvent('error'));
    await result;
    expect(session.isLoggedIn()).toBe(true);
  });

  it('logout clears token and user', () => {
    const session = setup('abc');
    session.logout();
    expect(session.isLoggedIn()).toBe(false);
    expect(session.user()).toBeNull();
    expect(sessionStorage.getItem('accessToken')).toBeNull();
  });
});
