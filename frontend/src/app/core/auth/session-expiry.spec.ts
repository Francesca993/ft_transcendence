import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Session } from './session';
import { SessionExpiry, tokenExpiry } from './session-expiry';

function jwt(exp: number): string {
  return `header.${btoa(JSON.stringify({ sub: 'u1', exp }))}.signature`;
}

describe('tokenExpiry', () => {
  it('reads the expiry of the token in milliseconds', () => {
    expect(tokenExpiry(jwt(1_800_000_000))).toBe(1_800_000_000_000);
  });

  it('gives null for a token it cannot read', () => {
    expect(tokenExpiry('abc')).toBeNull();
    expect(tokenExpiry(`header.${btoa('{"sub":"u1"}')}.signature`)).toBeNull();
  });
});

describe('SessionExpiry', () => {
  let navigate: ReturnType<typeof vi.fn>;

  function start(token: string): Session {
    sessionStorage.setItem('accessToken', token);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    TestBed.inject(SessionExpiry);
    TestBed.tick();
    return TestBed.inject(Session);
  }

  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('logs out and opens the login page when the token expires', () => {
    const session = start(jwt(Math.floor(Date.now() / 1000) + 60));

    vi.advanceTimersByTime(59_000);
    expect(session.token()).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1_000);
    expect(session.token()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/', expired: 1 },
    });
  });

  it('does nothing after a normal logout', () => {
    const session = start(jwt(Math.floor(Date.now() / 1000) + 60));
    session.logout();
    TestBed.tick();

    vi.advanceTimersByTime(120_000);
    expect(navigate).not.toHaveBeenCalled();
  });
});
