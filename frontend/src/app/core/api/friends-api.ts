import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Friend, FriendRequest, Friendship } from './models';

@Injectable({ providedIn: 'root' })
export class FriendsApi {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<Friend[]>('/api/friends');
  }

  received() {
    return this.http.get<FriendRequest[]>('/api/friends/requests/received');
  }

  sent() {
    return this.http.get<FriendRequest[]>('/api/friends/requests/sent');
  }

  send(recipientId: string) {
    return this.http.post<Friendship>('/api/friends/requests', { recipientId });
  }

  accept(requestId: string) {
    return this.http.patch<Friendship>(`/api/friends/requests/${requestId}/accept`, {});
  }

  deleteRequest(requestId: string) {
    return this.http.delete<void>(`/api/friends/requests/${requestId}`);
  }

  remove(friendId: string) {
    return this.http.delete<void>(`/api/friends/${friendId}`);
  }
}
