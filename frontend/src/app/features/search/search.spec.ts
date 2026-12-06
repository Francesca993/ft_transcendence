import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { TestBed } from '@angular/core/testing';
import { authGuard } from '../../core/auth/auth.guard';
import { authInterceptor } from '../../core/auth/auth-interceptor';
import { Me, OrgRole, Page, Task } from '../../core/api/models';
import { Search } from './search';

const DUE_FROM = '2026-06-01T00:00:00.000Z';

function me(role: OrgRole): Me {
  return {
    id: 'u1',
    email: 'a@test.dev',
    displayName: 'A',
    avatarUrl: 'default.png',
    systemRole: 'USER',
    preferredLanguage: 'it',
    createdAt: '2026-01-01T00:00:00.000Z',
    organizations: [
      { id: 'o1', name: 'My Org', createdAt: '2026-01-01T00:00:00.000Z', role },
      { id: 'o2', name: 'Other', createdAt: '2026-01-01T00:00:00.000Z', role },
    ],
  };
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    projectId: 'p1',
    title: 'Ship the search',
    description: 'Words in the description',
    status: 'IN_PROGRESS',
    dueDate: '2026-06-15T12:00:00.000Z',
    assigneeId: 'u2',
    position: 0,
    version: 1,
    createdAt: '2026-06-01T00:00:00.000Z',
    ...overrides,
  };
}

function result(items: Task[], total = items.length, page = 1, pageSize = 20): Page<Task> {
  return { items, page, pageSize, total };
}

describe('Search', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let el: HTMLElement;

  async function open(url: string, role: OrgRole = 'MEMBER'): Promise<void> {
    sessionStorage.setItem('accessToken', 'abc');
    await TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: 'search', canActivate: [authGuard], component: Search }]),
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, Search);
    http.expectOne('/api/users/me').flush(me(role));
    el = harness.fixture.nativeElement as HTMLElement;
  }

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
  });

  function lists(org: string): void {
    http.expectOne(`/api/organizations/${org}/members`).flush([
      {
        userId: 'u2',
        displayName: 'Bea',
        avatarUrl: 'b.png',
        role: 'MEMBER',
        joinedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    http.expectOne(`/api/organizations/${org}/projects`).flush([
      {
        id: 'p1',
        orgId: org,
        name: 'Site',
        description: null,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
  }

  function searchOf(org: string) {
    return http.expectOne(
      (req) => req.method === 'GET' && req.url === `/api/organizations/${org}/search/tasks`,
    );
  }

  async function settle(): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
    el = harness.fixture.nativeElement as HTMLElement;
  }

  function query(): URLSearchParams {
    return new URL(TestBed.inject(Router).url, 'http://local').searchParams;
  }

  function choose(name: string, value: string): void {
    const field = el.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
    field.value = value;
    field.dispatchEvent(new Event('change'));
  }

  function button(text: string): HTMLButtonElement {
    return Array.from(el.querySelectorAll('button')).find((item) => item.textContent?.includes(text))!;
  }

  it('reloads a shared link into the same search and shows the page', async () => {
    const url =
      '/search?org=o1&q=alpha+beta&status=IN_PROGRESS&assigneeId=u2&projectId=p1' +
      `&dueFrom=${encodeURIComponent(DUE_FROM)}&dueTo=${encodeURIComponent('2026-06-30T23:59:00.000Z')}` +
      '&sort=title&order=asc&page=2&pageSize=10';
    await open(url);
    lists('o1');
    const first = searchOf('o1');
    expect(first.request.headers.get('Authorization')).toBe('Bearer abc');
    expect(first.request.params.get('q')).toBe('alpha beta');
    expect(first.request.params.get('status')).toBe('IN_PROGRESS');
    expect(first.request.params.get('assigneeId')).toBe('u2');
    expect(first.request.params.get('projectId')).toBe('p1');
    expect(first.request.params.get('dueFrom')).toBe(DUE_FROM);
    expect(first.request.params.get('dueTo')).toBe('2026-06-30T23:59:00.000Z');
    expect(first.request.params.get('sort')).toBe('title');
    expect(first.request.params.get('order')).toBe('asc');
    expect(first.request.params.get('page')).toBe('2');
    expect(first.request.params.get('pageSize')).toBe('10');
    expect(first.request.params.has('org')).toBe(false);
    first.flush(result([task()], 12, 2, 10));
    await settle();

    expect(el.textContent).toContain('Ship the search');
    expect(el.textContent).toContain('Words in the description');
    expect(el.textContent).toContain('Site');
    expect(el.textContent).toContain('Bea');
    expect(el.textContent).toContain('board.columns.IN_PROGRESS');
    expect(el.textContent).toContain('search.total');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('/organizations/o1/projects/p1');

    await harness.navigateByUrl('/search');
    await settle();
    expect(el.textContent).toContain('search.chooseOrganization');

    await harness.navigateByUrl(url);
    lists('o1');
    const again = searchOf('o1');
    expect(again.request.params.get('q')).toBe('alpha beta');
    expect(again.request.params.get('page')).toBe('2');
    again.flush(result([task()], 12, 2, 10));
    await settle();
    expect(el.textContent).toContain('Ship the search');
  });

  it('writes a changed filter into the URL and leaves defaults and empty filters out', async () => {
    await open(`/search?org=o1&dueFrom=${encodeURIComponent(DUE_FROM)}`);
    lists('o1');
    const first = searchOf('o1');
    expect(first.request.params.get('dueFrom')).toBe(DUE_FROM);
    expect(first.request.params.has('sort')).toBe(false);
    expect(first.request.params.has('order')).toBe(false);
    expect(first.request.params.has('page')).toBe(false);
    expect(first.request.params.has('pageSize')).toBe(false);
    first.flush(result([]));
    await settle();

    choose('status', 'DONE');
    await settle();
    const next = searchOf('o1');
    expect(query().get('status')).toBe('DONE');
    expect(query().get('dueFrom')).toBe(DUE_FROM);
    expect(query().get('sort')).toBeNull();
    expect(query().get('order')).toBeNull();
    expect(query().get('page')).toBeNull();
    expect(query().get('pageSize')).toBeNull();
    expect(query().get('q')).toBeNull();
    expect(next.request.params.get('status')).toBe('DONE');
    expect(next.request.params.get('dueFrom')).toBe(DUE_FROM);
    expect(next.request.params.has('sort')).toBe(false);
    next.flush(result([]));
    await settle();

    const input = el.querySelector<HTMLInputElement>('input[name="q"]')!;
    input.value = '   ';
    input.dispatchEvent(new Event('input'));
    await settle();
    expect(query().get('q')).toBeNull();
    http.expectNone((req) => req.url.endsWith('/search/tasks'));
  });

  it('turns the page and keeps the other filters', async () => {
    await open('/search?org=o1&q=alpha');
    lists('o1');
    searchOf('o1').flush(result([task()], 45));
    await settle();

    button('search.next').click();
    await settle();
    const next = searchOf('o1');
    expect(query().get('page')).toBe('2');
    expect(query().get('q')).toBe('alpha');
    expect(next.request.params.get('page')).toBe('2');
    expect(next.request.params.get('q')).toBe('alpha');
    next.flush(result([task({ id: 't2', title: 'Second page' })], 45, 2));
    await settle();
    expect(el.textContent).toContain('Second page');

    button('search.previous').click();
    await settle();
    const back = searchOf('o1');
    expect(query().get('page')).toBeNull();
    expect(back.request.params.has('page')).toBe(false);
    back.flush(result([task()], 45));
  });

  it('drops the assignee and the project when the organization changes', async () => {
    await open('/search?org=o1&assigneeId=u2&projectId=p1&q=alpha');
    lists('o1');
    searchOf('o1').flush(result([]));
    await settle();

    choose('org', 'o2');
    await settle();
    expect(query().get('org')).toBe('o2');
    expect(query().get('assigneeId')).toBeNull();
    expect(query().get('projectId')).toBeNull();
    expect(query().get('q')).toBe('alpha');
    lists('o2');
    const req = searchOf('o2');
    expect(req.request.params.has('assigneeId')).toBe(false);
    expect(req.request.params.has('projectId')).toBe(false);
    expect(req.request.params.get('q')).toBe('alpha');
    req.flush(result([]));
  });

  it('does not search until an organization is chosen', async () => {
    await open('/search');
    await settle();
    expect(el.textContent).toContain('search.chooseOrganization');
    http.expectNone((req) => req.url.includes('/search/tasks'));
    http.expectNone((req) => req.url.includes('/members'));
  });

  it('shows the server error when the user is not a member, without the tasks', async () => {
    await open('/search?org=o-x&q=alpha');
    http
      .expectOne('/api/organizations/o-x/members')
      .flush({ code: 'ORGANIZATION_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    http
      .expectOne('/api/organizations/o-x/projects')
      .flush({ code: 'ORGANIZATION_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    searchOf('o-x').flush(
      { statusCode: 404, code: 'ORGANIZATION_NOT_FOUND', message: 'no' },
      { status: 404, statusText: 'Not Found' },
    );
    await settle();

    expect(el.textContent).toContain('errors.ORGANIZATION_NOT_FOUND');
    expect(el.querySelector('.results')).toBeNull();
    expect(el.textContent).not.toContain('Ship the search');

    button('common.retry').click();
    lists('o-x');
    searchOf('o-x').flush(result([]));
    await settle();
    expect(el.textContent).toContain('search.empty');
  });

  it('does not call the search when the link has an invalid filter', async () => {
    await open(`/search?org=o1&q=${'a'.repeat(101)}`);
    lists('o1');
    await settle();
    expect(el.textContent).toContain('search.invalid');
    http.expectNone((req) => req.url.includes('/search/tasks'));
  });

  it('lets a guest search', async () => {
    await open('/search?org=o1', 'GUEST');
    lists('o1');
    const req = searchOf('o1');
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc');
    req.flush(result([task({ assigneeId: null, dueDate: null, description: null })]));
    await settle();

    expect(el.querySelector('form')).not.toBeNull();
    expect(el.textContent).toContain('Ship the search');
    expect(el.textContent).toContain('search.noDue');
    expect(el.textContent).not.toContain('INSUFFICIENT_ROLE');
  });

  it('shows a validation error from the server', async () => {
    await open('/search?org=o1&assigneeId=not-a-uuid');
    lists('o1');
    searchOf('o1').flush(
      { statusCode: 400, code: 'VALIDATION_ERROR', message: 'bad' },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();
    expect(el.textContent).toContain('errors.VALIDATION_ERROR');
    expect(el.querySelector('.results')).toBeNull();
  });
});
