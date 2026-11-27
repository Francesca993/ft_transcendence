import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Header } from './header';

describe('Header', () => {
  let fixture: ComponentFixture<Header>;

  async function setup(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [
        Header,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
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
  });

  it('shows the user menu and logs out', async () => {
    sessionStorage.setItem('accessToken', 'abc');
    await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('a[href="/login"]')).toBeNull();
    expect(el.querySelector('a[href="/data-tools"]')).not.toBeNull();

    el.querySelector<HTMLButtonElement>('button.user-menu')!.click();
    await fixture.whenStable();
    document.querySelector<HTMLButtonElement>('button.logout')!.click();
    await fixture.whenStable();

    expect(sessionStorage.getItem('accessToken')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/']);
    expect(el.querySelector('a[href="/login"]')).not.toBeNull();
  });
});
