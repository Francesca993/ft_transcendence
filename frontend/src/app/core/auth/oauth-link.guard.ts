import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

export const oauthLinkGuard: CanActivateFn = (route) => {
  const result = route.queryParamMap.get('oauth_link');
  if (!result) {
    return true;
  }
  return inject(Router).createUrlTree(['/profile'], { queryParams: { oauth_link: result } });
};
