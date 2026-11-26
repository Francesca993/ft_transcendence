import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  ActivatedRouteSnapshot,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { guestGuard } from './guest.guard';

describe('guestGuard', () => {
  function run(token: string | null) {
    sessionStorage.clear();
    if (token) {
      sessionStorage.setItem('accessToken', token);
    }
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    return TestBed.runInInjectionContext(() =>
      guestGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
    );
  }

  afterEach(() => sessionStorage.clear());

  it('lets a visitor open login and register', () => {
    expect(run(null)).toBe(true);
  });

  it('sends a logged-in user to the home page', () => {
    const result = run('abc');
    expect(result).toBeInstanceOf(UrlTree);
    expect((result as UrlTree).toString()).toBe('/');
  });
});
