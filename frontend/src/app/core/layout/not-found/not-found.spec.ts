import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { NotFound } from './not-found';

describe('NotFound', () => {
  let component: NotFound;
  let fixture: ComponentFixture<NotFound>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        NotFound,
        TranslocoTestingModule.forRoot({
          langs: { it: { notFound: { title: 'Pagina non trovata' } }, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(NotFound);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the translated title and a link back to the home page', () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('h1')?.textContent).toContain('Pagina non trovata');
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/');
  });
});
