import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { OrgRole, Task, TaskStatus } from '../../core/api/models';
import { Board, placed } from './board';

const URL = '/api/organizations/o1/projects/p1/tasks';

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

describe('placed', () => {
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
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Board);
    fixture.componentRef.setInput('orgId', 'o1');
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('role', role);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne(URL).flush(tasks);
    await fixture.whenStable();
  }

  afterEach(() => {
    http.verify();
  });

  function titlesIn(status: TaskStatus): string[] {
    const column = el.querySelector(`[aria-labelledby="column-${status}"]`)!;
    return Array.from(column.querySelectorAll('.task-title')).map((t) => t.textContent!.trim());
  }

  it('shows every task in its column, in order', async () => {
    await setup('MEMBER', [task('b', 'TODO', 1), task('a', 'TODO', 0), task('c', 'DONE', 0)]);
    expect(titlesIn('TODO')).toEqual(['Task a', 'Task b']);
    expect(titlesIn('IN_PROGRESS')).toEqual([]);
    expect(titlesIn('DONE')).toEqual(['Task c']);
  });

  it('lets a guest look but not create or move', async () => {
    await setup('GUEST', [task('a', 'TODO', 0)]);
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.task-menu')).toBeNull();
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
    expect(titlesIn('TODO')).toEqual(['New task']);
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
    expect(titlesIn('TODO')).toEqual([]);
    expect(titlesIn('DONE')).toEqual(['Task c', 'Task a']);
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
    expect(titlesIn('DONE')).toEqual(['Task a']);
  });
});
