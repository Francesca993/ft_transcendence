import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Session } from './session';

export const guestGuard: CanActivateFn = () => {
  if (!inject(Session).isLoggedIn()) {
    return true;
  }
  return inject(Router).createUrlTree(['/']);
};
