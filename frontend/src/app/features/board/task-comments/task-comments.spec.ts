import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Subject } from 'rxjs';
import { OrgRole, TaskComment } from '../../../core/api/models';
import { Session } from '../../../core/auth/session';
import { BoardCommentEvent, Realtime } from '../../../core/realtime/realtime';
import { TaskComments } from './task-comments';

const URL = '/api/organizations/o1/projects/p1/tasks/t1/comments';

function comment(id: string, authorId: string | null): TaskComment {
  return {
    id,
    taskId: 't1',
    text: `Comment ${id}`,
    createdAt: '2026-12-05T10:00:00.000Z',
    author: authorId ? { id: authorId, displayName: `User ${authorId}` } : null,
  };
}

class CommentSocket {
  readonly comments = new Subject<BoardCommentEvent>();
  readonly boardReady = new Subject<string>();
}

function commentEvent(entityId: string, taskId = 't1'): BoardCommentEvent {
  return { projectId: 'p1', taskId, entityId };
}

describe('TaskComments', () => {
  let realtime: CommentSocket;
  let fixture: ComponentFixture<TaskComments>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(role: OrgRole, comments: TaskComment[]): Promise<void> {
    realtime = new CommentSocket();
    await TestBed.configureTestingModule({
      imports: [
        TaskComments,
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Session, useValue: { user: () => ({ id: 'me' }) } },
        { provide: Realtime, useValue: realtime },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TaskComments);
    fixture.componentRef.setInput('orgId', 'o1');
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('taskId', 't1');
    fixture.componentRef.setInput('role', role);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne(URL).flush(comments);
    await fixture.whenStable();
  }

  afterEach(() => {
    http.verify();
  });

  function deletable(): string[] {
    return Array.from(el.querySelectorAll('.comment'))
      .filter((item) => item.querySelector('.delete'))
      .map((item) => item.querySelector('.text')!.textContent!.trim());
  }

  it('lets a member delete only their own comments', async () => {
    await setup('MEMBER', [comment('a', 'me'), comment('b', 'other'), comment('c', null)]);
    expect(el.querySelectorAll('.comment')).toHaveLength(3);
    expect(deletable()).toEqual(['Comment a']);
  });

  it('lets a moderator delete every comment', async () => {
    await setup('MODERATOR', [comment('a', 'me'), comment('b', 'other')]);
    expect(deletable()).toEqual(['Comment a', 'Comment b']);
  });

  it('lets a guest read but not write', async () => {
    await setup('GUEST', [comment('a', 'other')]);
    expect(el.querySelector('form')).toBeNull();
    expect(deletable()).toEqual([]);
  });

  it('adds the new comment at the end', async () => {
    await setup('MEMBER', [comment('a', 'other')]);
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = '  Hello  ';
    textarea.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ text: 'Hello' });
    request.flush({ ...comment('n', 'me'), text: 'Hello' });
    await fixture.whenStable();
    const texts = Array.from(el.querySelectorAll('.text')).map((t) => t.textContent!.trim());
    expect(texts).toEqual(['Comment a', 'Hello']);
  });

  it('leaves the field empty and without errors after sending', async () => {
    await setup('MEMBER', []);
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'Hello';
    textarea.dispatchEvent(new Event('input'));
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    http.expectOne(URL).flush({ ...comment('n', 'me'), text: 'Hello' });
    await fixture.whenStable();

    expect(textarea.value).toBe('');
    expect(el.querySelector('mat-error')).toBeNull();
  });

  const texts = () => Array.from(el.querySelectorAll('.text')).map((t) => t.textContent!.trim());

  function write(value: string): HTMLTextAreaElement {
    const textarea = el.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = value;
    textarea.dispatchEvent(new Event('input'));
    return textarea;
  }

  it('shows what others write and delete, without losing the draft', async () => {
    await setup('MEMBER', [comment('a', 'other')]);
    const textarea = write('half a sentence');

    realtime.comments.next(commentEvent('b'));
    http.expectOne(URL).flush([comment('a', 'other'), comment('b', 'other')]);
    await fixture.whenStable();
    expect(texts()).toEqual(['Comment a', 'Comment b']);

    realtime.comments.next(commentEvent('a'));
    http.expectOne(URL).flush([comment('b', 'other')]);
    await fixture.whenStable();
    expect(texts()).toEqual(['Comment b']);
    expect(textarea.value).toBe('half a sentence');
  });

  it('ignores other tasks and reads again after a reconnect', async () => {
    await setup('MEMBER', []);
    realtime.comments.next(commentEvent('x', 't2'));
    realtime.boardReady.next('p2');
    http.expectNone(URL);
    realtime.boardReady.next('p1');
    http.expectOne(URL).flush([comment('a', 'other')]);
    await fixture.whenStable();
    expect(texts()).toEqual(['Comment a']);
  });

  it('shows a new comment once when the socket is faster than the reply', async () => {
    await setup('MEMBER', []);
    write('Hello');
    el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const create = http.expectOne(URL);
    realtime.comments.next(commentEvent('n'));
    http.expectOne(URL).flush([comment('n', 'me'), comment('o', 'other')]);
    create.flush(comment('n', 'me'));
    await fixture.whenStable();
    expect(texts()).toEqual(['Comment n', 'Comment o']);
  });

  it('keeps the newest list when an older reply comes last', async () => {
    await setup('MEMBER', []);
    realtime.comments.next(commentEvent('a'));
    const slow = http.expectOne(URL);
    realtime.comments.next(commentEvent('b'));
    http.expectOne(URL).flush([comment('a', 'other'), comment('b', 'other')]);
    slow.flush([comment('a', 'other')]);
    await fixture.whenStable();
    expect(texts()).toEqual(['Comment a', 'Comment b']);
  });
});
