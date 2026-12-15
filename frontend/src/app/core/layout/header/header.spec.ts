import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Header } from './header';
import { Session } from '../../auth/session';
import { signal } from '@angular/core';
import { UnreadNotifications } from '../../../features/notifications/unread-notifications';

describe('Header', () => {
  let fixture: ComponentFixture<Header>;
  const unreadCount = signal(0);

  async function setup(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [
        Header,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: UnreadNotifications, useValue: { count: unreadCount } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Header);
    await fixture.whenStable();
  }

  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('shows the login and register links when logged out', async () => {
    sessionStorage.clear();
    await setup();
    const hrefs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a')).map(
      (a) => a.getAttribute('href'),
    );
    expect(hrefs).toContain('/login');
    expect(hrefs).toContain('/register');
    expect(hrefs).not.toContain('/data-tools');
    expect(hrefs).not.toContain('/search');
    expect(hrefs).not.toContain('/notifications');
  });

  it('shows the bell with the number of unread notifications', async () => {
    sessionStorage.setItem('accessToken', 'abc');
    unreadCount.set(0);
    await setup();
    const el: HTMLElement = fixture.nativeElement;
    const bell = el.querySelector('a.notifications')!;
    expect(bell.getAttribute('href')).toBe('/notifications');
    expect(bell.classList).toContain('mat-badge-hidden');

    unreadCount.set(120);
    await fixture.whenStable();
    expect(bell.classList).not.toContain('mat-badge-hidden');
    expect(bell.querySelector('.mat-badge-content')?.textContent).toContain('99+');
  });

  it('shows the user menu and logs out', async () => {
    sessionStorage.setItem('accessToken', 'abc');
    await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('a[href="/login"]')).toBeNull();
    expect(el.querySelector('a[href="/data-tools"]')).not.toBeNull();
    expect(el.querySelector('a[href="/search"]')).not.toBeNull();

    el.querySelector<HTMLButtonElement>('button.user-menu')!.click();
    await fixture.whenStable();
    document.querySelector<HTMLButtonElement>('button.logout')!.click();
    await fixture.whenStable();

    expect(sessionStorage.getItem('accessToken')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/']);
    expect(el.querySelector('a[href="/login"]')).not.toBeNull();
  });

  it('shows the avatar of the user and the link to the profile', async () => {
    sessionStorage.setItem('accessToken', 'abc');
    await setup();
    TestBed.inject(Session).loadUser().subscribe();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/users/me')
      .flush({ id: 'u1', displayName: 'Ada', avatarUrl: 'a.png', organizations: [] });
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;

    const button = el.querySelector<HTMLButtonElement>('button.user-menu')!;
    expect(button.querySelector('app-avatar img')?.getAttribute('src')).toBe(
      '/api/users/u1/avatar?v=a.png',
    );
    expect(button.textContent).toContain('Ada');

    button.click();
    await fixture.whenStable();
    expect(document.querySelector('a.profile')?.getAttribute('href')).toBe('/profile');
  });

  it.each([
    ['USER', null],
    ['ADMIN', '/admin/users'],
  ])('shows the user management link to the right role: %s', async (systemRole, href) => {
    sessionStorage.setItem('accessToken', 'abc');
    await setup();
    TestBed.inject(Session).loadUser().subscribe();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/users/me')
      .flush({ id: 'u1', displayName: 'Ada', avatarUrl: 'a.png', systemRole, organizations: [] });
    await fixture.whenStable();

    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('button.user-menu')!.click();
    await fixture.whenStable();
    expect(document.querySelector('a.admin')?.getAttribute('href') ?? null).toBe(href);
  });
});
