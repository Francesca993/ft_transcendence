import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { MatDatepickerInputHarness } from '@angular/material/datepicker/testing';
import { MatInputHarness, MatNativeSelectHarness } from '@angular/material/input/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { of, Subject } from 'rxjs';
import { Member, OrgRole, Task, TaskStatus } from '../../core/api/models';
import { provideLocalDates } from '../../core/i18n/date-adapter';
import { BoardTaskEvent, BoardViewers, MembershipRemoved, Realtime } from '../../core/realtime/realtime';
import { ConfirmDialog } from '../../shared/ui/confirm-dialog/confirm-dialog';
import { Notifier } from '../../shared/ui/notifier';
import { Board, placed } from './board';

const URL = '/api/organizations/o1/projects/p1/tasks';
const MEMBERS_URL = '/api/organizations/o1/members';
const MEMBERS: Member[] = [
  { userId: 'u1', displayName: 'Ada', avatarUrl: 'default.png', role: 'MEMBER', joinedAt: '' },
];

function task(id: string, status: TaskStatus, position: number): Task {
  return {
    id,
    projectId: 'p1',
    title: `Task ${id}`,
    description: null,
    status,
    dueDate: null,
    assigneeId: null,
    position,
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function titlesIn(element: HTMLElement, status: TaskStatus): string[] {
  const column = element.querySelector(`[aria-labelledby="column-${status}"]`)!;
  return Array.from(column.querySelectorAll('.task-title')).map((item) => item.textContent!.trim());
}

describe('placed', () => {
  it('inserts a missing task at its server position without shifting around out-of-order arrivals', () => {
    const tasks = [task('c', 'TODO', 2)];

    const result = placed(tasks, task('a', 'TODO', 0), 'TODO', 0);

    expect(result.sort((a, b) => a.position - b.position).map((item) => item.id)).toEqual(['a', 'c']);
    expect(result.find((item) => item.id === 'c')?.position).toBe(2);
  });

  it('puts the task in the new column and numbers that column again', () => {
    const tasks = [task('a', 'TODO', 0), task('b', 'TODO', 1), task('c', 'DONE', 0)];
    const result = placed(tasks, tasks[1], 'DONE', 0);
    expect(result.find((t) => t.id === 'b')).toMatchObject({ status: 'DONE', position: 0 });
    expect(result.find((t) => t.id === 'c')).toMatchObject({ status: 'DONE', position: 1 });
    expect(result.find((t) => t.id === 'a')).toMatchObject({ status: 'TODO', position: 0 });
  });

  it('reorders inside the same column', () => {
    const tasks = [task('a', 'TODO', 0), task('b', 'TODO', 1), task('c', 'TODO', 2)];
    const result = placed(tasks, tasks[0], 'TODO', 2);
    const order = result.sort((x, y) => x.position - y.position).map((t) => t.id);
    expect(order).toEqual(['b', 'c', 'a']);
  });
});

describe('Board', () => {
  let fixture: ComponentFixture<Board>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(role: OrgRole, tasks: Task[]): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [
        Board,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideLocalDates(),
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of(false) }) } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Board);
    fixture.componentRef.setInput('orgId', 'o1');
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('role', role);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne(URL).flush(tasks);
    http.expectOne(MEMBERS_URL).flush(MEMBERS);
    await fixture.whenStable();
  }

  afterEach(() => {
    http.verify();
  });

  it('shows every task in its column, in order', async () => {
    await setup('MEMBER', [task('b', 'TODO', 1), task('a', 'TODO', 0), task('c', 'DONE', 0)]);
    expect(titlesIn(el, 'TODO')).toEqual(['Task a', 'Task b']);
    expect(titlesIn(el, 'IN_PROGRESS')).toEqual([]);
    expect(titlesIn(el, 'DONE')).toEqual(['Task c']);
  });

  it('lets a guest look but not create, move, or delete', async () => {
    await setup('GUEST', [task('a', 'TODO', 0)]);
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.task-menu')).toBeNull();
    expect(el.querySelector('.task-delete-button')).toBeNull();
  });

  it('creates a task and shows it in the first column', async () => {
    await setup('MEMBER', []);
    const input = el.querySelector<HTMLInputElement>('input')!;
    input.value = '  New task  ';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ title: 'New task' });
    request.flush({ ...task('n', 'TODO', 0), title: 'New task' });
    await fixture.whenStable();
    expect(titlesIn(el, 'TODO')).toEqual(['New task']);
  });

  it('shows who each task is assigned to', async () => {
    await setup('GUEST', [{ ...task('a', 'TODO', 0), assigneeId: 'u1' }, task('b', 'TODO', 1)]);
    const cards = el.querySelectorAll('.task');
    expect(cards[0].querySelector('.assignee')?.textContent).toContain('Ada');
    expect(cards[1].querySelector('.assignee')).toBeNull();
  });

  it('creates a task with description, due date and assignee', async () => {
    await setup('MEMBER', []);
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const title = el.querySelector<HTMLInputElement>('input[formcontrolname="title"]')!;
    title.value = 'Full task';
    title.dispatchEvent(new Event('input'));

    el.querySelector<HTMLButtonElement>('.details-toggle')!.click();
    await fixture.whenStable();
    http.expectOne(MEMBERS_URL).flush(MEMBERS);
    const notes = await loader.getHarness(MatInputHarness.with({ selector: 'textarea' }));
    await notes.setValue('  Some notes  ');
    await (await loader.getHarness(MatDatepickerInputHarness)).setValue('31/12/2026');
    const assignee = await loader.getHarness(MatNativeSelectHarness);
    await assignee.selectOptions({ text: 'Ada' });

    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = http.expectOne((r) => r.method === 'POST');
    expect(request.request.body).toEqual({
      title: 'Full task',
      description: 'Some notes',
      dueDate: '2026-12-31T00:00:00.000Z',
      assigneeId: 'u1',
    });
    request.flush({ ...task('n', 'TODO', 0), title: 'Full task', assigneeId: 'u1' });
    await fixture.whenStable();
    expect(el.querySelector('.task .assignee')?.textContent).toContain('Ada');
  });

  it('does not send the details once the panel is closed again', async () => {
    await setup('MEMBER', []);
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const title = el.querySelector<HTMLInputElement>('input[formcontrolname="title"]')!;
    title.value = 'Short task';
    title.dispatchEvent(new Event('input'));
    const toggle = el.querySelector<HTMLButtonElement>('.details-toggle')!;
    toggle.click();
    await fixture.whenStable();
    http.expectOne(MEMBERS_URL).flush(MEMBERS);
    const notes = await loader.getHarness(MatInputHarness.with({ selector: 'textarea' }));
    await notes.setValue('Notes');
    toggle.click();
    await fixture.whenStable();
    expect(el.querySelector('textarea')).toBeNull();

    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = http.expectOne((r) => r.method === 'POST');
    expect(request.request.body).toEqual({ title: 'Short task' });
    request.flush({ ...task('n', 'TODO', 0), title: 'Short task' });
  });

  it('moves a task from the menu to the end of another column', async () => {
    await setup('MEMBER', [task('a', 'TODO', 0), task('c', 'DONE', 0)]);
    el.querySelector<HTMLButtonElement>('.task-menu')!.click();
    await fixture.whenStable();
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>('[mat-menu-item]'));
    expect(items).toHaveLength(2);
    items[1].click();
    const request = http.expectOne(`${URL}/a/move`);
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ version: 1, status: 'DONE', position: 1 });
    request.flush({ ...task('a', 'DONE', 1), version: 2 });
    await fixture.whenStable();
    expect(titlesIn(el, 'TODO')).toEqual([]);
    expect(titlesIn(el, 'DONE')).toEqual(['Task c', 'Task a']);
  });

  it('reloads the board when the server refuses the move', async () => {
    await setup('MEMBER', [task('a', 'TODO', 0)]);
    el.querySelector<HTMLButtonElement>('.task-menu')!.click();
    await fixture.whenStable();
    document.querySelector<HTMLButtonElement>('[mat-menu-item]')!.click();

    http
      .expectOne(`${URL}/a/move`)
      .flush({ code: 'TASK_VERSION_CONFLICT' }, { status: 409, statusText: 'Conflict' });
    http.expectOne(URL).flush([{ ...task('a', 'DONE', 0), version: 2 }]);
    await fixture.whenStable();
    expect(titlesIn(el, 'DONE')).toEqual(['Task a']);
  });

  it('links each task to its page', async () => {
    await setup('GUEST', [task('a', 'TODO', 0)]);
    const link = el.querySelector<HTMLAnchorElement>('a.task-title')!;
    expect(link.getAttribute('href')).toBe('/organizations/o1/projects/p1/tasks/a');
  });

  it('marks a late task, unless it is done', async () => {
    const late = '2020-01-01T00:00:00.000Z';
    await setup('MEMBER', [
      { ...task('a', 'TODO', 0), dueDate: late },
      { ...task('b', 'DONE', 0), dueDate: late },
    ]);
    expect(el.querySelectorAll('.due')).toHaveLength(2);
    expect(el.querySelectorAll('.due.overdue')).toHaveLength(1);
  });
});

class BoardSocket {
  readonly tasks = new Subject<BoardTaskEvent>();
  readonly removals = new Subject<MembershipRemoved>();
  readonly viewers = new Subject<BoardViewers>();
  readonly boardReady = new Subject<string>();
  readonly watchBoard = vi.fn();
  readonly leaveBoard = vi.fn();
}

function taskCreated(card: Task, actorId = 'u2'): BoardTaskEvent {
  return {
    name: 'task.created',
    actorId,
    orgId: 'o1',
    projectId: 'p1',
    entityId: card.id,
    task: card,
  };
}

describe('Board updates from the socket', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  async function setupBoard(initialTasks?: Task[]) {
    const realtime = new BoardSocket();
    const dialog = {
      open: vi.fn().mockReturnValue({ afterClosed: () => of(true) }),
    };
    await TestBed.configureTestingModule({
      imports: [
        Board,
        TranslocoTestingModule.forRoot({
          langs: { it: {}, en: {}, es: {} },
          translocoConfig: { availableLangs: ['it', 'en', 'es'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatDialog, useValue: dialog },
        { provide: Realtime, useValue: realtime },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(Board);
    fixture.componentRef.setInput('orgId', 'o1');
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('role', 'MEMBER');
    const http = TestBed.inject(HttpTestingController);
    const el: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne(MEMBERS_URL).flush(MEMBERS);
    const initialLoad = http.expectOne(URL);
    if (initialTasks) {
      initialLoad.flush(initialTasks);
      await fixture.whenStable();
    }
    return { fixture, http, el, realtime, initialLoad, dialog };
  }

  it('shows a created task received from another board session without moving it', async () => {
    const { fixture, http, el, realtime } = await setupBoard([task('a', 'TODO', 0)]);
    const created = task('new', 'TODO', 1);

    realtime.tasks.next(taskCreated(created));

    http.expectNone(URL);
    fixture.detectChanges();
    expect(el.querySelector('[aria-labelledby="column-TODO"]')?.textContent).toContain('Task new');
    expect(titlesIn(el, 'TODO')).toEqual(['Task a', 'Task new']);
  });

  it('leaves the title empty and without errors after adding a task', async () => {
    const { fixture, http, el } = await setupBoard([]);
    const input = el.querySelector<HTMLInputElement>('input')!;
    input.value = 'New task';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    http.expectOne((request) => request.method === 'POST').flush(task('new', 'TODO', 0));
    await fixture.whenStable();

    expect(input.value).toBe('');
    expect(el.querySelector('mat-error')).toBeNull();
  });

  it('does not duplicate a task when its socket event arrives before the create response', async () => {
    const { fixture, http, el, realtime } = await setupBoard([]);
    const input = el.querySelector<HTMLInputElement>('input')!;
    input.value = 'New task';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = http.expectOne(URL);
    const created = { ...task('new', 'TODO', 0), title: 'New task' };

    realtime.tasks.next(taskCreated(created));
    realtime.tasks.next({
      ...taskCreated({ ...created, title: 'Updated remotely', version: 2 }),
      name: 'task.updated',
    });
    fixture.detectChanges();
    request.flush(created);
    await fixture.whenStable();

    expect(titlesIn(el, 'TODO')).toEqual(['Updated remotely']);
  });

  it('keeps a successful create when the initial board response is still pending', async () => {
    const { fixture, http, el, initialLoad } = await setupBoard();
    const input = el.querySelector<HTMLInputElement>('input')!;
    input.value = 'Created task';
    input.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    http.expectOne((request) => request.method === 'POST').flush(task('new', 'TODO', 1));
    http.expectOne(URL).flush([task('old', 'TODO', 0), task('new', 'TODO', 1)]);
    initialLoad.flush([]);
    await fixture.whenStable();

    expect(titlesIn(el, 'TODO')).toEqual(['Task old', 'Task new']);
  });

  it('does not lose a creation received while the initial board load is pending', async () => {
    const { fixture, http, el, realtime, initialLoad } = await setupBoard();
    const created = task('new', 'TODO', 0);

    realtime.tasks.next(taskCreated(created));

    http.expectOne(URL).flush([created]);
    initialLoad.flush([]);
    await fixture.whenStable();

    expect(titlesIn(el, 'TODO')).toEqual(['Task new']);
  });

  it('does not get stuck loading when a deletion arrives before the initial list', async () => {
    const { fixture, http, el, realtime, initialLoad } = await setupBoard();

    realtime.tasks.next({
      name: 'task.deleted',
      actorId: 'u2',
      orgId: 'o1',
      projectId: 'p1',
      entityId: 'deleted',
    });

    http.expectOne(URL).flush([]);
    initialLoad.flush([task('deleted', 'TODO', 0)]);
    await fixture.whenStable();

    expect(titlesIn(el, 'TODO')).toEqual([]);
  });

  it('refreshes after joining the board room to catch events missed during the initial load', async () => {
    const { fixture, http, el, realtime, initialLoad } = await setupBoard();
    initialLoad.flush([]);
    await fixture.whenStable();

    realtime.boardReady.next('p1');
    http.expectOne(URL).flush([task('created-during-join', 'TODO', 0)]);
    await fixture.whenStable();

    expect(titlesIn(el, 'TODO')).toEqual(['Task created-during-join']);
  });

  it('keeps concurrent creations ordered by their server positions when events arrive out of order', async () => {
    const { fixture, el, realtime } = await setupBoard([]);

    realtime.tasks.next(taskCreated(task('c', 'TODO', 2), 'user-c'));
    realtime.tasks.next(taskCreated(task('b', 'TODO', 1), 'user-b'));
    realtime.tasks.next(taskCreated(task('a', 'TODO', 0), 'user-a'));

    fixture.detectChanges();
    expect(titlesIn(el, 'TODO')).toEqual(['Task a', 'Task b', 'Task c']);
  });

  it('keeps move updates working and shows who is watching', async () => {
    const { fixture, http, el, realtime } = await setupBoard([task('a', 'TODO', 0)]);
    expect(realtime.watchBoard).toHaveBeenCalledWith('p1');

    realtime.tasks.next({
      name: 'task.moved',
      actorId: 'someone-else',
      orgId: 'o1',
      projectId: 'p1',
      entityId: 'a',
      from: 'TODO',
      to: 'DONE',
      position: 0,
      version: 2,
    });
    http.expectNone(URL);
    fixture.detectChanges();
    expect(el.querySelector('[aria-labelledby="column-DONE"]')?.textContent).toContain('Task a');
    expect(el.querySelector('[aria-labelledby="column-TODO"]')?.textContent).not.toContain('Task a');

    realtime.viewers.next({
      orgId: 'o1',
      projectId: 'p1',
      viewers: [{ id: 'u2', displayName: 'Bea' }],
    });
    fixture.detectChanges();
    expect(el.textContent).toContain('Bea');
  });

  it('confirms task deletion and removes the card after the API succeeds', async () => {
    const { fixture, http, el, dialog } = await setupBoard([task('a', 'TODO', 0)]);
    const notifySuccess = vi.spyOn(TestBed.inject(Notifier), 'success');

    el.querySelector<HTMLButtonElement>('.task-delete-button')!.click();

    expect(dialog.open).toHaveBeenCalledWith(ConfirmDialog, {
      data: {
        titleKey: 'board.delete.confirmTitle',
        messageKey: 'board.delete.confirmText',
        params: { title: 'Task a' },
        confirmKey: 'board.delete.submit',
        danger: true,
      },
    });
    const request = http.expectOne(`${URL}/a`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(titlesIn(el, 'TODO')).toEqual([]);
    expect(notifySuccess).toHaveBeenCalledWith('board.delete.done', { title: 'Task a' });
  });

  it('does not delete a task when the confirmation is cancelled', async () => {
    const { fixture, http, el, dialog } = await setupBoard([task('a', 'TODO', 0)]);
    dialog.open.mockReturnValue({ afterClosed: () => of(false) });

    el.querySelector<HTMLButtonElement>('.task-delete-button')!.click();

    http.expectNone(`${URL}/a`);
    expect(titlesIn(el, 'TODO')).toEqual(['Task a']);
  });

  it('keeps the task visible and reports an API error when deletion fails', async () => {
    const { fixture, http, el } = await setupBoard([task('a', 'TODO', 0)]);
    const notifyError = vi.spyOn(TestBed.inject(Notifier), 'error');

    el.querySelector<HTMLButtonElement>('.task-delete-button')!.click();
    http.expectOne(`${URL}/a`).flush({ code: 'TASK_NOT_FOUND' }, { status: 404, statusText: 'Not Found' });

    expect(titlesIn(el, 'TODO')).toEqual(['Task a']);
    expect(notifyError).toHaveBeenCalledWith('errors.TASK_NOT_FOUND');
  });

  it('removes a task deleted by another board session without reloading the list', async () => {
    const { fixture, http, el, realtime } = await setupBoard([task('a', 'TODO', 0)]);

    realtime.tasks.next({
      name: 'task.deleted',
      actorId: 'u2',
      orgId: 'o1',
      projectId: 'p1',
      entityId: 'a',
    });

    http.expectNone(URL);
    fixture.detectChanges();
    expect(titlesIn(el, 'TODO')).toEqual([]);
  });

  it('keeps a newer remote update when an older move response arrives later', async () => {
    const { fixture, http, el, realtime } = await setupBoard([task('a', 'TODO', 0)]);
    el.querySelector<HTMLButtonElement>('.task-menu')!.click();
    await fixture.whenStable();
    document.querySelectorAll<HTMLButtonElement>('[mat-menu-item]')[1].click();
    const move = http.expectOne(`${URL}/a/move`);

    realtime.tasks.next({
      ...taskCreated({ ...task('a', 'TODO', 0), title: 'Updated remotely', version: 3 }),
      name: 'task.updated',
    });
    move.flush({ ...task('a', 'DONE', 0), version: 2 });
    await fixture.whenStable();

    expect(titlesIn(el, 'TODO')).toEqual(['Updated remotely']);
    expect(titlesIn(el, 'DONE')).toEqual([]);
  });

  it('notifies about a failed realtime refresh without hiding the current board', async () => {
    const { fixture, http, el, realtime } = await setupBoard([task('a', 'TODO', 0)]);
    const notifyError = vi.spyOn(TestBed.inject(Notifier), 'error');

    realtime.boardReady.next('p1');
    http.expectOne(URL).flush({ code: 'TEMPORARY_FAILURE' }, { status: 500, statusText: 'Error' });

    expect(notifyError).toHaveBeenCalledWith('errors.TEMPORARY_FAILURE');
    expect(titlesIn(el, 'TODO')).toEqual(['Task a']);
  });

  it('ignores stale task and move events instead of regressing the task version', async () => {
    const current = { ...task('a', 'DONE', 0), title: 'Current', version: 3 };
    const { fixture, el, realtime } = await setupBoard([current]);

    realtime.tasks.next({
      name: 'task.moved',
      actorId: 'u2',
      orgId: 'o1',
      projectId: 'p1',
      entityId: 'a',
      to: 'TODO',
      position: 0,
      version: 2,
    });
    realtime.tasks.next({
      ...taskCreated({ ...task('a', 'TODO', 0), title: 'Stale', version: 1 }),
      name: 'task.updated',
    });

    fixture.detectChanges();
    expect(titlesIn(el, 'DONE')).toEqual(['Current']);
    expect(titlesIn(el, 'TODO')).toEqual([]);
  });
});
