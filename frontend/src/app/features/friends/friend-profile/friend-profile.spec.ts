import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { routes } from '../../../app.routes';
import { Session } from '../../../core/auth/session';
import { Subject } from 'rxjs';
import { Realtime } from '../../../core/realtime/realtime';
import { FriendProfile } from './friend-profile';

const friend = { id: 'u2', displayName: 'Ada', avatarUrl: 'avatar.png', online: true };

describe('FriendProfile routing', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideRouter(routes),
        {
          provide: Realtime,
          useValue: {
            friendships: new Subject(),
            connections: new Subject(),
            friendPresence: new Subject(),
          },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Session, useValue: { isLoggedIn: () => true } },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });
  afterEach(() => http.verify());

  it('opens the profile by clicking the confirmed friend name', async () => {
    await harness.navigateByUrl('/friends');
    http.expectOne('/api/friends').flush([friend]);
    http.expectOne('/api/friends/requests/received').flush([]);
    http.expectOne('/api/friends/requests/sent').flush([]);
    harness.detectChanges();
    const link = harness.routeNativeElement!.querySelector<HTMLAnchorElement>('a.name')!;
    expect(link.getAttribute('href')).toBe('/friends/u2');
    expect(harness.routeNativeElement?.textContent).toContain('friends.actions.remove');
    link.click();
    await harness.fixture.whenStable();
    http.expectOne('/api/friends').flush([friend]);
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toContain('Ada');
  });

  it('loads direct URLs and fetches again after page recreation', async () => {
    let coverVariant: string | null | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      await harness.navigateByUrl('/friends/u2', FriendProfile);
      expect(harness.routeNativeElement?.querySelector('mat-progress-bar')).not.toBeNull();
      const request = http.expectOne('/api/friends');
      expect(request.request.method).toBe('GET');
      request.flush([friend]);
      harness.detectChanges();
      const variant = harness.routeNativeElement
        ?.querySelector('.cover')
        ?.getAttribute('data-variant');
      if (attempt === 0) coverVariant = variant;
      expect(variant).toBe(coverVariant);
      expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Ada');
      expect(harness.routeNativeElement?.textContent).toContain('friends.status.online');
      expect(harness.routeNativeElement?.querySelector('a')?.getAttribute('href')).toBe('/friends');
      const image = harness.routeNativeElement!.querySelector('img')!;
      expect(image.getAttribute('src')).toBe('/api/users/u2/avatar?v=avatar.png');
      image.dispatchEvent(new Event('error'));
      harness.detectChanges();
      expect(harness.routeNativeElement?.querySelector('mat-icon')).not.toBeNull();
      await harness.navigateByUrl('/');
    }
  });

  it('shows unavailable outside the confirmed list and reloads on parameter changes', async () => {
    await harness.navigateByUrl('/friends/unknown', FriendProfile);
    http.expectOne('/api/friends').flush([friend]);
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('friends.profile.unavailable');
    expect(harness.routeNativeElement?.textContent).not.toContain('Ada');
    await harness.navigateByUrl('/friends/u2', FriendProfile);
    http.expectOne('/api/friends').flush([{ ...friend, online: false }]);
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('friends.status.offline');
  });

  it('distinguishes API errors from unavailable profiles', async () => {
    await harness.navigateByUrl('/friends/u2', FriendProfile);
    http.expectOne('/api/friends').flush(null, { status: 500, statusText: 'Server error' });
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('[role="alert"]')?.textContent).toContain(
      'friends.profile.error',
    );
    expect(harness.routeNativeElement?.textContent).not.toContain('friends.profile.unavailable');
    expect(harness.routeNativeElement?.querySelector('mat-progress-bar')).toBeNull();
  });
});
