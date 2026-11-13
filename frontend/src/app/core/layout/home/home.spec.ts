import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Home } from './home';

describe('Home', () => {
  let component: Home;
  let fixture: ComponentFixture<Home>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        Home,
        TranslocoTestingModule.forRoot({
          langs: { it: { home: { title: 'Benvenuto' } }, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(Home);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the title, the links to register and login, and one card for each feature', () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('h1')?.textContent).toContain('Benvenuto');
    const links = Array.from(element.querySelectorAll('.actions a')).map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toEqual(['/register', '/login']);
    expect(element.querySelectorAll('mat-card').length).toBe(3);
  });
});
