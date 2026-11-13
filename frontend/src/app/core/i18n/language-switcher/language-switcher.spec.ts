import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LanguageSwitcher } from './language-switcher';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';

describe('LanguageSwitcher', () => {
  let component: LanguageSwitcher;
  let fixture: ComponentFixture<LanguageSwitcher>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        LanguageSwitcher,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LanguageSwitcher);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens the language menu and switches to each supported language', async () => {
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
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage denied');
    });
    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();
    document.querySelector<HTMLButtonElement>('button[lang="es"]')!.click();
    await fixture.whenStable();
    expect(TestBed.inject(TranslocoService).getActiveLang()).toBe('es');
  });
});
