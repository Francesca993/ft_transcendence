import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Terms } from './terms';

describe('Terms', () => {
  let component: Terms;
  let fixture: ComponentFixture<Terms>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        Terms,
        TranslocoTestingModule.forRoot({
          langs: {
            it: { terms: { title: 'Termini di servizio', sections: { conduct: { title: '5. Obblighi di condotta' } } } },
            en: {},
            es: {},
          },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Terms);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the translated title and one heading per section', () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('h1')?.textContent).toContain('Termini di servizio');
    expect(element.querySelectorAll('section h2').length).toBe(8);
    expect(element.textContent).toContain('5. Obblighi di condotta');
  });
});
