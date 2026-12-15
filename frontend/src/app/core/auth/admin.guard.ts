import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { User } from '../api/models';
import { canInSystem } from './permissions';
import { Session } from './session';

// It goes after authGuard. It only hides the page: the server checks the role on every request.
export const adminGuard: CanActivateFn = () => {
  const session = inject(Session);
  const home = inject(Router).createUrlTree(['/']);
  const check = (user: User) => canInSystem(user.systemRole, 'user:list') || home;

  const user = session.user();
  if (user) {
    return check(user);
  }
return session.loadUser().pipe(
    map(check),
    catchError(() => of(home)),
  );
};