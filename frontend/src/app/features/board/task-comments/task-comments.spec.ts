import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { OrgRole, TaskComment } from '../../../core/api/models';
import { Session } from '../../../core/auth/session';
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

describe('TaskComments', () => {
  let fixture: ComponentFixture<TaskComments>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(role: OrgRole, comments: TaskComment[]): Promise<void> {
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
});
