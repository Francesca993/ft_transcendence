import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { AppNotification, NotificationPage } from './models';

@Injectable({ providedIn: 'root' })
export class NotificationsApi {
  private readonly http = inject(HttpClient);

  list(page: number, pageSize: number, unreadOnly = false) {
    let params = new HttpParams().set('page', page).set('pageSize', pageSize);
    if (unreadOnly) {
      params = params.set('unread', true);
    }
    return this.http.get<NotificationPage>('/api/notifications', { params });
  }

  setRead(notificationId: string, read: boolean) {
    return this.http.patch<AppNotification>(`/api/notifications/${notificationId}`, { read });
  }
}
