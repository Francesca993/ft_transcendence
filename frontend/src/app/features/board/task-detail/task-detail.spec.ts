import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { OrgRole, Task } from '../../../core/api/models';
import { provideLocalDates } from '../../../core/i18n/date-adapter';
import { TaskDetail } from './task-detail';

const URL = '/api/organizations/o1/projects/p1/tasks/t1';

const TASK: Task = {
  id: 't1',
  projectId: 'p1',
  title: 'Write the docs',
  description: null,
  status: 'TODO',
  dueDate: '2026-12-05T00:00:00.000Z',
  assigneeId: null,
  position: 0,
  version: 3,
  createdAt: '2026-12-01T00:00:00.000Z',
};

describe('TaskDetail', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let el: HTMLElement;

  async function setup(role: OrgRole): Promise<void> {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideLocalDates(),
        provideRouter([
          { path: 'organizations/:orgId/projects/:projectId/tasks/:taskId', component: TaskDetail },
        ]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/organizations/o1/projects/p1/tasks/t1');
    http
      .expectOne('/api/users/me')
      .flush({ id: 'me', organizations: [{ id: 'o1', name: 'Org', role }] });
    http.expectOne(URL).flush(TASK);
    http
      .expectOne('/api/organizations/o1/members')
      .flush([{ userId: 'u2', displayName: 'Ada', avatarUrl: '', role: 'MEMBER', joinedAt: '' }]);
    harness.detectChanges();
    http.expectOne(`${URL}/comments`).flush([]);
    await harness.fixture.whenStable();
    el = harness.routeNativeElement!;
  }

  async function settle(): Promise<void> {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  afterEach(() => {
    http.verify();
  });

  function type(selector: string, value: string): void {
    const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('shows the task in the form', async () => {
    await setup('MEMBER');
    expect(el.querySelector('h1')!.textContent).toContain('Write the docs');
    expect(el.querySelector<HTMLInputElement>('input[formControlName="title"]')!.value).toBe(
      'Write the docs',
    );
  });

  it('lets a guest read but not change or delete', async () => {
    await setup('GUEST');
    expect(el.querySelector<HTMLInputElement>('input[formControlName="title"]')!.disabled).toBe(
      true,
    );
    expect(el.querySelector('button[type="submit"]')).toBeNull();
    expect(el.querySelector('.danger')).toBeNull();
  });

  it('saves with the version it loaded', async () => {
    await setup('MEMBER');
    type('input[formControlName="title"]', '  Write the guide  ');
    type('textarea[formControlName="description"]', '   ');
    await settle();
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({
      version: 3,
      title: 'Write the guide',
      description: null,
      dueDate: '2026-12-05T00:00:00.000Z',
      assigneeId: null,
    });
    request.flush({ ...TASK, title: 'Write the guide', version: 4 });
    await settle();
    expect(el.querySelector('h1')!.textContent).toContain('Write the guide');
  });

  it('offers to reload when someone else saved first', async () => {
    await setup('MEMBER');
    type('input[formControlName="title"]', 'Mine');
    await settle();
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    http
      .expectOne(URL)
      .flush({ code: 'TASK_VERSION_CONFLICT' }, { status: 409, statusText: 'Conflict' });
    await settle();
    const alert = el.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain('tasks.edit.conflict');

    alert.querySelector('button')!.click();
    http.expectOne(URL).flush({ ...TASK, title: 'Theirs', version: 4 });
    await settle();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('input[formControlName="title"]')!.value).toBe(
      'Theirs',
    );
  });
});
