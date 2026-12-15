import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { User } from '../../core/api/models';
import { Session } from '../../core/auth/session';
import { Notifier } from '../../shared/ui/notifier';
import { ADMIN_USERS_PAGE_SIZE, AdminUsers } from './admin-users';

function user(changes: Partial<User> = {}): User {
  return {
    id: 'u2',
    email: 'bob@example.com',
    displayName: 'Bob',
    avatarUrl: 'default.png',
    systemRole: 'USER',
    preferredLanguage: 'it',
    createdAt: '2026-12-01T10:00:00.000Z',
    ...changes,
  };
}

const ME = user({ id: 'u1', email: 'ada@example.com', displayName: 'Ada', systemRole: 'ADMIN' });

describe('AdminUsers', () => {
  let fixture: ComponentFixture<AdminUsers>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const notifier = { success: vi.fn(), error: vi.fn() };

  async function flushList(items: User[], total = items.length, page = 1, q = '') {
    const text = q ? `&q=${q}` : '';
    http
      .expectOne(`/api/admin/users?page=${page}&pageSize=${ADMIN_USERS_PAGE_SIZE}${text}`)
      .flush({ items, page, pageSize: ADMIN_USERS_PAGE_SIZE, total });
    await fixture.whenStable();
  }

  async function click(selector: string, root: ParentNode = el) {
    root.querySelector<HTMLButtonElement>(selector)!.click();
    await fixture.whenStable();
  }

  function type(selector: string, value: string, root: ParentNode = el) {
    const field = root.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
  }

  async function submit(form: string, root: ParentNode = el) {
    root.querySelector(form)!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [
        AdminUsers,
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
        { provide: Notifier, useValue: notifier },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(Session).loadUser().subscribe();
    http.expectOne('/api/users/me').flush({ ...ME, organizations: [] });
    fixture = TestBed.createComponent(AdminUsers);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('lists the users, without the delete button on the own account', async () => {
    await flushList([ME, user()]);
    const rows = el.querySelectorAll('li');
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('.delete')).toBeNull();
    expect(rows[1].textContent).toContain('bob@example.com');
    expect(rows[1].textContent).toContain('admin.roles.USER');
    expect(rows[1].querySelector('.delete')).not.toBeNull();
  });

  it('searches from the first page and shows everybody again', async () => {
    await flushList([ME], 45);
    await click('.next');
    await flushList([user()], 45, 2);

    type('input[type="search"]', ' bob ');
    await submit('form.search');
    await flushList([user()], 1, 1, 'bob');

    await click('.show-all');
    await flushList([ME, user()]);
    expect(el.querySelector('.show-all')).toBeNull();
  });

  it('shows a message when nobody is found', async () => {
    await flushList([]);
    expect(el.querySelector('.empty')?.textContent).toContain('admin.empty');
  });

  it('sends only the changed fields and reloads', async () => {
    await flushList([ME, user()]);
    await click('li:nth-child(2) .edit');
    type('app-user-edit-dialog select', 'ADMIN', document);
    await submit('app-user-edit-dialog form', document);

    const patch = http.expectOne('/api/admin/users/u2');
    expect(patch.request.body).toEqual({ systemRole: 'ADMIN' });
    patch.flush(user({ systemRole: 'ADMIN' }));
    await fixture.whenStable();
    await flushList([ME, user({ systemRole: 'ADMIN' })]);
    expect(notifier.success).toHaveBeenCalledWith('admin.edit.saved', { name: 'Bob' });
  });

  it('keeps the dialog open with the error of the server', async () => {
    await flushList([ME, user()]);
    await click('li:nth-child(2) .edit');
    type('app-user-edit-dialog input', 'Bobby', document);
    await submit('app-user-edit-dialog form', document);
    http
      .expectOne('/api/admin/users/u2')
      .flush({ code: 'INSUFFICIENT_ROLE' }, { status: 403, statusText: 'Forbidden' });
    await fixture.whenStable();
    expect(document.querySelector('app-user-edit-dialog [role="alert"]')?.textContent).toContain(
      'errors.INSUFFICIENT_ROLE',
    );
  });

  it('does not let admins change their own role, and updates their name in the session', async () => {
    await flushList([ME]);
    await click('.edit');
    const select = document.querySelector<HTMLSelectElement>('app-user-edit-dialog select')!;
    expect(select.disabled).toBe(true);

    type('app-user-edit-dialog input', 'Ada L.', document);
    await submit('app-user-edit-dialog form', document);
    const patch = http.expectOne('/api/admin/users/u1');
    expect(patch.request.body).toEqual({ displayName: 'Ada L.' });
    patch.flush({ ...ME, displayName: 'Ada L.' });
    await fixture.whenStable();
    await flushList([{ ...ME, displayName: 'Ada L.' }]);
    expect(TestBed.inject(Session).user()?.displayName).toBe('Ada L.');
  });

  it('deletes a user after the confirmation and leaves an empty last page', async () => {
    await flushList([ME], 21);
    await click('.next');
    await flushList([user()], 21, 2);

    await click('.delete');
    await click('app-confirm-dialog button.danger', document);
    const request = http.expectOne('/api/admin/users/u2');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    await flushList([], 20, 2);
    await flushList([ME], 20, 1);
    expect(notifier.success).toHaveBeenCalledWith('admin.delete.done', { name: 'Bob' });
  });

  it('explains why the only moderator of an organization cannot be deleted', async () => {
    await flushList([ME, user()]);
    await click('.delete');
    await click('app-confirm-dialog button.danger', document);
    http
      .expectOne('/api/admin/users/u2')
      .flush({ code: 'LAST_MODERATOR' }, { status: 409, statusText: 'Conflict' });
    await flushList([ME, user()]);
    expect(notifier.error).toHaveBeenCalledWith('admin.delete.lastModerator', { name: 'Bob' });
  });

  it('shows the error of the list and retries', async () => {
    http
      .expectOne((request) => request.url === '/api/admin/users')
      .flush({ code: 'INSUFFICIENT_ROLE' }, { status: 403, statusText: 'Forbidden' });
    await fixture.whenStable();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('errors.INSUFFICIENT_ROLE');
    await click('.retry');
    await flushList([ME]);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
