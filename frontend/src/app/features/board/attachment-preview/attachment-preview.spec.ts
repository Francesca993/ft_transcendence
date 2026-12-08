import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { TaskAttachment } from '../../../core/api/models';
import { AttachmentPreview, AttachmentPreviewData } from './attachment-preview';

const URL = '/api/organizations/o1/projects/p1/tasks/t1/attachments/a1/content';
const URL_API = globalThis.URL as unknown as {
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
};

describe('AttachmentPreview', () => {
  let fixture: ComponentFixture<AttachmentPreview>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const created: Blob[] = [];
  const revoked: string[] = [];

  async function open(mimeType: string): Promise<void> {
    URL_API.createObjectURL = (blob: Blob) => {
      created.push(blob);
      return 'blob:preview';
    };
    URL_API.revokeObjectURL = (url: string) => void revoked.push(url);
    const attachment: TaskAttachment = {
      id: 'a1',
      taskId: 't1',
      fileName: mimeType === 'application/pdf' ? 'plan.pdf' : 'photo.png',
      mimeType,
      size: 10,
      createdAt: '2026-12-08T10:00:00.000Z',
      uploader: null,
    };
    const data: AttachmentPreviewData = { orgId: 'o1', projectId: 'p1', taskId: 't1', attachment };
    await TestBed.configureTestingModule({
      imports: [
        AttachmentPreview,
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AttachmentPreview);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  beforeEach(() => {
    created.length = 0;
    revoked.length = 0;
  });

  afterEach(() => {
    http.verify();
  });

  it('shows an image and frees its address on close', async () => {
    await open('image/png');
    http.expectOne(URL).flush(new Blob(['x']));
    await fixture.whenStable();
    expect(el.querySelector('img')!.getAttribute('src')).toBe('blob:preview');
    expect(created[0].type).toBe('image/png');
    expect(el.querySelector('a[download]')!.getAttribute('download')).toBe('photo.png');

    fixture.destroy();
    expect(revoked).toEqual(['blob:preview']);
  });

  it('shows a PDF in a frame', async () => {
    await open('application/pdf');
    http.expectOne(URL).flush(new Blob(['x']));
    await fixture.whenStable();
    expect(el.querySelector('iframe')).not.toBeNull();
    expect(el.querySelector('img')).toBeNull();
  });

  it('says when the file cannot be read', async () => {
    await open('image/png');
    http.expectOne(URL).flush(new Blob(), { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('errors.NOT_FOUND');
  });
});
