import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  convertToParamMap,
  provideRouter,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { oauthLinkGuard } from './oauth-link.guard';

describe('oauthLinkGuard', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  function run(params: Record<string, string>) {
    const route = { queryParamMap: convertToParamMap(params) } as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() => oauthLinkGuard(route, {} as RouterStateSnapshot));
  }

  it('lets the home page open normally', () => {
    expect(run({})).toBe(true);
  });

  it('sends the result of the 42 link to the profile page', () => {
    const result = run({ oauth_link: 'success' }) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/profile?oauth_link=success');
  });
});
