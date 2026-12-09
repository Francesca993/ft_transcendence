import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Subject } from 'rxjs';
import { OrgRole, Task } from '../../../core/api/models';
import { provideLocalDates } from '../../../core/i18n/date-adapter';
import {
  BoardAttachmentEvent,
  BoardCommentEvent,
  BoardTaskEvent,
  MembershipRemoved,
  Realtime,
} from '../../../core/realtime/realtime';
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

class TaskSocket {
  readonly tasks = new Subject<BoardTaskEvent>();
  readonly comments = new Subject<BoardCommentEvent>();
  readonly removals = new Subject<MembershipRemoved>();
  readonly attachments = new Subject<BoardAttachmentEvent>();
  readonly boardReady = new Subject<string>();
  readonly watchBoard = vi.fn();
  readonly leaveBoard = vi.fn();
}

function taskEvent(name: BoardTaskEvent['name'], entityId = 't1'): BoardTaskEvent {
  return { name, actorId: 'u2', orgId: 'o1', projectId: 'p1', entityId };
}

describe('TaskDetail', () => {
  let realtime: TaskSocket;
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let el: HTMLElement;

  async function setup(role: OrgRole): Promise<void> {
    realtime = new TaskSocket();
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
        { provide: Realtime, useValue: realtime },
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
    http.expectOne(`${URL}/attachments`).flush([]);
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

  const titleInput = () => el.querySelector<HTMLInputElement>('input[formControlName="title"]')!;
  const submit = () => el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

  async function remote(change: Partial<Task>): Promise<void> {
    realtime.tasks.next(taskEvent('task.updated'));
    http.expectOne(URL).flush({ ...TASK, version: 4, ...change });
    await settle();
  }

  it('holds the board room of its project while it is open', async () => {
    await setup('MEMBER');
    expect(realtime.watchBoard).toHaveBeenCalledWith('p1');
    expect(realtime.leaveBoard).not.toHaveBeenCalled();
    harness.fixture.destroy();
    expect(realtime.leaveBoard).toHaveBeenCalledWith('p1');
  });

  it('shows what someone else changed while the form is untouched', async () => {
    await setup('MEMBER');
    await remote({ title: 'Theirs', status: 'DONE' });
    expect(el.querySelector('h1')!.textContent).toContain('Theirs');
    expect(el.querySelector('.status')!.textContent).toContain('board.columns.DONE');
    expect(titleInput().value).toBe('Theirs');
  });

  it('keeps what the user is typing and offers to reload', async () => {
    await setup('MEMBER');
    type('input[formControlName="title"]', 'Mine');
    await remote({ title: 'Theirs' });
    expect(titleInput().value).toBe('Mine');
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('tasks.edit.conflict');

    submit();
    const request = http.expectOne(URL);
    expect(request.request.body.version).toBe(3);
    request.flush({ code: 'TASK_VERSION_CONFLICT' }, { status: 409, statusText: 'Conflict' });
  });

  it('follows a move while the user is typing, without a conflict', async () => {
    await setup('MEMBER');
    type('input[formControlName="title"]', 'Mine');
    await remote({ status: 'DONE' });
    expect(titleInput().value).toBe('Mine');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('.status')!.textContent).toContain('board.columns.DONE');

    submit();
    const request = http.expectOne(URL);
    expect(request.request.body.version).toBe(4);
    request.flush({ ...TASK, title: 'Mine', status: 'DONE', version: 5 });
  });

  it('does not take its own save for somebody else, even when the socket is faster', async () => {
    await setup('MEMBER');
    type('input[formControlName="title"]', 'Mine');
    await settle();
    submit();
    const save = http.expectOne(URL);
    realtime.tasks.next(taskEvent('task.updated'));
    http.expectNone(URL);

    save.flush({ ...TASK, title: 'Mine', version: 4 });
    http.expectOne(URL).flush({ ...TASK, title: 'Mine', version: 4 });
    await settle();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(titleInput().value).toBe('Mine');
  });

  it('ignores other tasks and replies that are not newer', async () => {
    await setup('MEMBER');
    realtime.tasks.next(taskEvent('task.updated', 't2'));
    realtime.boardReady.next('p2');
    http.expectNone(URL);

    await remote({ title: 'Old', version: 3 });
    expect(titleInput().value).toBe('Write the docs');
  });

  it('says the task is gone, and a slower reply does not bring it back', async () => {
    await setup('MEMBER');
    realtime.tasks.next(taskEvent('task.updated'));
    const slow = http.expectOne(URL);
    realtime.tasks.next(taskEvent('task.deleted'));
    http.expectOne(URL).flush({ code: 'TASK_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    slow.flush({ ...TASK, version: 4 });
    await settle();
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('errors.TASK_NOT_FOUND');
  });

  it('reads again after a reconnect and when the user is removed', async () => {
    await setup('MEMBER');
    realtime.boardReady.next('p1');
    http.expectOne(URL).flush(TASK);
    http.expectOne(`${URL}/attachments`).flush([]);
    http.expectOne(`${URL}/comments`).flush([]);
    realtime.removals.next({ orgId: 'o1', userId: 'someone-else' });
    http.expectNone(URL);
    realtime.removals.next({ orgId: 'o1', userId: 'me' });
    http
      .expectOne(URL)
      .flush({ code: 'ORGANIZATION_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(el.querySelector('form')).toBeNull();
  });
});
