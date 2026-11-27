import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { Me, OrgRole } from '../../core/api/models';
import { DataTools } from './data-tools';

function me(role: OrgRole): Me {
  return {
    id: 'u1',
    email: 'a@test.dev',
    displayName: 'A',
    avatarUrl: 'default.png',
    systemRole: 'USER',
    preferredLanguage: 'it',
    createdAt: '2026-01-01T00:00:00.000Z',
    organizations: [{ id: 'o1', name: 'My Org', createdAt: '2026-01-01T00:00:00.000Z', role }],
  };
}

describe('DataTools', () => {
  let fixture: ComponentFixture<DataTools>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(role: OrgRole = 'MEMBER'): Promise<void> {
    sessionStorage.setItem('accessToken', 'abc');
    await TestBed.configureTestingModule({
      imports: [
        DataTools,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DataTools);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    http.expectOne('/api/users/me').flush(me(role));
    await fixture.whenStable();
  }

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  function button(text: string): HTMLButtonElement {
    return Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;
  }

  async function pick(file: File): Promise<void> {
    const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  it('lists the organizations of the user', async () => {
    await setup();
    expect(el.querySelector('option')?.textContent).toContain('My Org');
  });

  it('downloads the export of the selected organization', async () => {
    await setup();
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    button('dataTools.export.submit').click();
    const req = http.expectOne('/api/organizations/o1/export?format=json');
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['{"projects":[]}']));
    await fixture.whenStable();

    expect(createUrl).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
  });

  it('rejects a file with the wrong extension without calling the API', async () => {
    await setup();
    await pick(new File(['a,b'], 'data.csv'));

    expect(el.querySelector('.form-error')?.textContent).toContain('dataTools.import.wrongType');
    expect(button('dataTools.import.submit').disabled).toBe(true);
    http.expectNone((req) => req.url.endsWith('/import'));
  });

  it('imports a file and shows how many projects and tasks were created', async () => {
    await setup();
    await pick(new File(['{"projects":[]}'], 'data.json'));

    button('dataTools.import.submit').click();
    const req = http.expectOne('/api/organizations/o1/import?format=json');
    expect(req.request.body instanceof FormData).toBe(true);
    req.flush({ projects: 2, tasks: 5 });
    await fixture.whenStable();

    expect(el.querySelector('.form-success')).not.toBeNull();
  });

  it('lists the problems when the server rejects the file', async () => {
    await setup();
    await pick(new File(['{}'], 'data.json'));

    button('dataTools.import.submit').click();
    http
      .expectOne('/api/organizations/o1/import?format=json')
      .flush(
        { code: 'IMPORT_INVALID', details: ['projects[0]: name is required'] },
        { status: 400, statusText: 'Bad Request' },
      );
    await fixture.whenStable();

    expect(el.querySelector('.form-error')?.textContent).toContain('errors.IMPORT_INVALID');
    expect(el.querySelector('.problems li')?.textContent).toContain('name is required');
  });

  it('only offers the export to guests', async () => {
    await setup('GUEST');
    expect(el.querySelector('input[type="file"]')).toBeNull();
    expect(el.textContent).toContain('dataTools.import.guest');
  });
});
