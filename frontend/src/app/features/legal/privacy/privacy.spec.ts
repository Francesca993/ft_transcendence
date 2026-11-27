import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Privacy } from './privacy';

describe('Privacy', () => {
  let component: Privacy;
  let fixture: ComponentFixture<Privacy>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        Privacy,
        TranslocoTestingModule.forRoot({
          langs: {
            it: { privacy: { title: 'Privacy Policy', sections: { data: { title: '2. Categorie di dati trattati' } } } },
            en: {},
            es: {},
          },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Privacy);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the translated title and one heading per section', () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('h1')?.textContent).toContain('Privacy Policy');
    expect(element.querySelectorAll('section h2').length).toBe(9);
    expect(element.textContent).toContain('2. Categorie di dati trattati');
  });
});
