import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { FriendsApi } from '../../../core/api/friends-api';
import { Friend } from '../../../core/api/models';
import { Avatar } from '../../../shared/ui/avatar/avatar';

type ProfileState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'error' }
  | { status: 'ready'; friend: Friend };

@Component({
  selector: 'app-friend-profile',
  imports: [
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatProgressBarModule,
    TranslocoPipe,
    Avatar,
  ],
  templateUrl: './friend-profile.html',
  styleUrl: './friend-profile.scss',
})
export class FriendProfile {
  private readonly api = inject(FriendsApi);
  protected readonly state = signal<ProfileState>({ status: 'loading' });

  protected readonly coverVariant = computed(() => {
    const profile = this.state();
    if (profile.status !== 'ready') return 0;
    let hash = 0;
    for (const character of profile.friend.id) {
      hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    }
    return hash % 3;
  });

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(
        switchMap((params) =>
          this.api.list().pipe(
            map((friends): ProfileState => {
              const friend = friends.find((item) => item.id === params.get('friendId'));
              return friend ? { status: 'ready', friend } : { status: 'unavailable' };
            }),
            catchError(() => of<ProfileState>({ status: 'error' })),
            startWith<ProfileState>({ status: 'loading' }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this.state.set(state));
  }
}
