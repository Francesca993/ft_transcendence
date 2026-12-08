import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { of, Subject } from 'rxjs';
import { OrgRole, TaskAttachment } from '../../../core/api/models';
import { Session } from '../../../core/auth/session';
import { BoardAttachmentEvent, Realtime } from '../../../core/realtime/realtime';
import { fileSize, TaskAttachments } from './task-attachments';

const URL = '/api/organizations/o1/projects/p1/tasks/t1/attachments';

function attachment(id: string, uploaderId: string | null): TaskAttachment {
  return {
    id,
    taskId: 't1',
    fileName: `${id}.png`,
    mimeType: 'image/png',
    size: 2048,
    createdAt: '2026-12-08T10:00:00.000Z',
    uploader: uploaderId ? { id: uploaderId, displayName: `User ${uploaderId}` } : null,
  };
}

class AttachmentSocket {
  readonly attachments = new Subject<BoardAttachmentEvent>();
  readonly boardReady = new Subject<string>();
}

describe('TaskAttachments', () => {
  let realtime: AttachmentSocket;
  let dialog: { open: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<TaskAttachments>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function setup(role: OrgRole, attachments: TaskAttachment[]): Promise<void> {
    realtime = new AttachmentSocket();
    dialog = { open: vi.fn(() => ({ afterClosed: () => of(true) })) };
    await TestBed.configureTestingModule({
      imports: [
        TaskAttachments,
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
        { provide: MatDialog, useValue: dialog },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TaskAttachments);
    fixture.componentRef.setInput('orgId', 'o1');
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('taskId', 't1');
    fixture.componentRef.setInput('role', role);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.detectChanges();
    http.expectOne(URL).flush(attachments);
    await fixture.whenStable();
  }

  afterEach(() => {
    http.verify();
  });

  const names = () =>
    Array.from(el.querySelectorAll('.attachment .name')).map((n) => n.textContent!.trim());

  function deletable(): string[] {
    return Array.from(el.querySelectorAll('.attachment'))
      .filter((item) => item.querySelector('.delete'))
      .map((item) => item.querySelector('.name')!.textContent!.trim());
  }

  function choose(file: File): void {
    const input = el.querySelector<HTMLInputElement>('.file-input')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  function png(bytes = 100): File {
    return new File([new Uint8Array(bytes)], 'photo.png', { type: 'image/png' });
  }

  it('lets a member delete only their own files', async () => {
    await setup('MEMBER', [attachment('a', 'me'), attachment('b', 'other'), attachment('c', null)]);
    expect(names()).toEqual(['a.png', 'b.png', 'c.png']);
    expect(deletable()).toEqual(['a.png']);
    expect(el.querySelector('.choose')).not.toBeNull();
  });

  it('lets a moderator delete every file', async () => {
    await setup('MODERATOR', [attachment('a', 'me'), attachment('b', 'other')]);
    expect(deletable()).toEqual(['a.png', 'b.png']);
  });

  it('lets a guest see and download but not add or delete', async () => {
    await setup('GUEST', [attachment('a', 'other')]);
    expect(el.querySelector('.choose')).toBeNull();
    expect(deletable()).toEqual([]);
    expect(el.querySelector('.preview')).not.toBeNull();
    expect(el.querySelector('.download')).not.toBeNull();
  });

  it('refuses a wrong type or a file over 10 MB before sending it', async () => {
    await setup('MEMBER', []);
    choose(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain(
      'errors.ATTACHMENT_TYPE_NOT_ALLOWED',
    );

    choose(png(10 * 1024 * 1024 + 1));
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain(
      'errors.ATTACHMENT_TOO_LARGE',
    );
    http.expectNone(URL);
  });

  it('shows the progress and adds the file at the end', async () => {
    await setup('MEMBER', [attachment('a', 'other')]);
    choose(png());
    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect((request.request.body as FormData).get('file')).toBeInstanceOf(File);

    request.event({ type: HttpEventType.UploadProgress, loaded: 40, total: 100 });
    await fixture.whenStable();
    expect(el.querySelector('.upload')!.textContent).toContain('tasks.attachments.uploading');
    expect(el.querySelector<HTMLButtonElement>('.choose')!.disabled).toBe(true);

    request.flush(attachment('n', 'me'));
    await fixture.whenStable();
    expect(el.querySelector('.upload')).toBeNull();
    expect(names()).toEqual(['a.png', 'n.png']);
  });

  it('stops the upload when the user cancels', async () => {
    await setup('MEMBER', []);
    choose(png());
    const request = http.expectOne(URL);
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('.upload button')!.click();
    await fixture.whenStable();
    expect(request.cancelled).toBe(true);
    expect(el.querySelector('.upload')).toBeNull();
  });

  it('shows the reason the server gives', async () => {
    await setup('MEMBER', []);
    choose(png());
    http
      .expectOne(URL)
      .flush({ code: 'ATTACHMENT_LIMIT' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('errors.ATTACHMENT_LIMIT');
  });

  it('cannot add more once the task has 20 files', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => attachment(`f${i}`, 'other'));
    await setup('MEMBER', twenty);
    expect(el.querySelector<HTMLButtonElement>('.choose')!.disabled).toBe(true);
    expect(el.querySelector('.hint')!.textContent).toContain('tasks.attachments.full');
  });

  it('deletes after the confirmation', async () => {
    await setup('MEMBER', [attachment('a', 'me'), attachment('b', 'other')]);
    el.querySelector<HTMLButtonElement>('.delete')!.click();
    const request = http.expectOne(`${URL}/a`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    expect(names()).toEqual(['b.png']);
  });

  it('opens the preview of a file', async () => {
    await setup('GUEST', [attachment('a', 'other')]);
    el.querySelector<HTMLButtonElement>('.preview')!.click();
    expect(dialog.open).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: { orgId: 'o1', projectId: 'p1', taskId: 't1', attachment: attachment('a', 'other') },
      }),
    );
  });

  it('follows what others add and delete, and ignores other tasks', async () => {
    await setup('MEMBER', []);
    realtime.attachments.next({ projectId: 'p1', taskId: 't2', entityId: 'x' });
    realtime.boardReady.next('p2');
    http.expectNone(URL);

    realtime.attachments.next({ projectId: 'p1', taskId: 't1', entityId: 'a' });
    http.expectOne(URL).flush([attachment('a', 'other')]);
    await fixture.whenStable();
    expect(names()).toEqual(['a.png']);

    realtime.boardReady.next('p1');
    http.expectOne(URL).flush([]);
    await fixture.whenStable();
    expect(names()).toEqual([]);
  });

  it('writes sizes in the language of the page', () => {
    expect(fileSize(512, 'en')).toBe('512 byte');
    expect(fileSize(2048, 'en')).toBe('2 kB');
    expect(fileSize(1.5 * 1024 * 1024, 'it')).toBe('1,5 MB');
  });
});
