import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LanguageSwitcher } from './language-switcher';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Notifier } from '../../../shared/ui/notifier';
import { provideHttpClient } from '@angular/common/http';

describe('LanguageSwitcher', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<LanguageSwitcher>;

  async function setup(token: string | null = null): Promise<void> {
    sessionStorage.clear();
    if (token) {
      sessionStorage.setItem('accessToken', token);
    }
    await TestBed.configureTestingModule({
      imports: [
        LanguageSwitcher,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(LanguageSwitcher);
    http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
  }

  async function choose(lang: string): Promise<void> {
    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();
    document.querySelector<HTMLButtonElement>(`button[lang="${lang}"]`)!.click();
    await fixture.whenStable();
  }

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
    sessionStorage.clear();
  });

  it('should create', async () => {
    await setup();
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('opens the language menu and switches to each supported language', async () => {
    await setup();
    const stored = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => undefined);
    const transloco = TestBed.inject(TranslocoService);
    const trigger = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    for (const language of ['en', 'es', 'it']) {
      trigger.click();
      await fixture.whenStable();
      const options = Array.from(document.querySelectorAll<HTMLButtonElement>('button[lang]'));
      expect(options.map((option) => option.lang)).toEqual(['it', 'en', 'es']);
      options.find((candidate) => candidate.lang === language)!.click();
      await fixture.whenStable();
      expect(transloco.getActiveLang()).toBe(language);
      expect(stored).toHaveBeenLastCalledWith('lang', language);
    }
  });

  it('still switches language when browser storage is unavailable', async () => {
    await setup();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage denied');
    });
    await choose('es');
    expect(TestBed.inject(TranslocoService).getActiveLang()).toBe('es');
  });

  it('does not call the API when logged out', async () => {
    await setup();
    await choose('en');
    http.expectNone('/api/users/me');
  });

  it('saves the language in the profile when logged in', async () => {
    await setup('abc');
    await choose('en');
    const request = http.expectOne('/api/users/me');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ preferredLanguage: 'en' });
    request.flush({ id: '1', preferredLanguage: 'en' });
  });

  it('warns when the profile cannot be saved', async () => {
    await setup('abc');
    const error = vi.spyOn(TestBed.inject(Notifier), 'error').mockImplementation(() => undefined);
    await choose('en');
    http.expectOne('/api/users/me').flush(null, { status: 500, statusText: 'Server Error' });
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith('profile.languageNotSaved'));
    expect(TestBed.inject(TranslocoService).getActiveLang()).toBe('en');
  });
});
