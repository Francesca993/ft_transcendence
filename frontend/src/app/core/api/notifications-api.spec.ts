import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NotificationsApi } from './notifications-api';

describe('NotificationsApi', () => {
  let api: NotificationsApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(NotificationsApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists a page, with the unread filter only when asked', () => {
    api.list(2, 20).subscribe();
    expect(http.expectOne('/api/notifications?page=2&pageSize=20').request.method).toBe('GET');

    api.list(1, 1, true).subscribe();
    http.expectOne('/api/notifications?page=1&pageSize=1&unread=true');
  });

  it('marks a notification read or unread', () => {
    api.setRead('n1', true).subscribe();
    const request = http.expectOne('/api/notifications/n1');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ read: true });
  });
});
