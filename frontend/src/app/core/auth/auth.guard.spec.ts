import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ActivatedRouteSnapshot,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { authGuard } from './auth.guard';

describe('authGuard', () => {
  function run(token: string | null, url: string) {
    sessionStorage.clear();
    if (token) {
      sessionStorage.setItem('accessToken', token);
    }
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const state = { url } as RouterStateSnapshot;
    return TestBed.runInInjectionContext(() => authGuard({} as ActivatedRouteSnapshot, state));
  }

  afterEach(() => sessionStorage.clear());

  it('lets a logged-in user through', () => {
    expect(run('abc', '/profile')).toBe(true);
  });

  it('sends a visitor to the login page and remembers where they wanted to go', () => {
    const result = run(null, '/profile');
    expect(result).toBeInstanceOf(UrlTree);
    expect((result as UrlTree).toString()).toBe('/login?returnUrl=%2Fprofile');
  });
});
