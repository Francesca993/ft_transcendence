import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

export interface TaskStateCounts {
  tasksTodo: number;
  tasksStarted: number;
  tasksCompleted: number;
}

export interface ActivityCounts extends TaskStateCounts {
  activities: number;
  tasksCreated: number;
  commentsCreated: number;
}

export interface DailyActivity extends ActivityCounts {
  date: string;
}

// Both are null for the actions of a deleted account.
export interface UserActivity extends ActivityCounts {
  userId: string | null;
  displayName: string | null;
}

export interface ActivityReport {
  from: string;
  to: string;
  timeZone: string;
  totals: ActivityCounts;
  byDay: DailyActivity[];
  byUser: UserActivity[];
  unassigned: TaskStateCounts;
}

export interface ActivityQuery {
  from: string;
  to: string;
  timeZone: string;
}

@Injectable({ providedIn: 'root' })
export class AnalyticsApi {
  private readonly http = inject(HttpClient);

  activity(orgId: string, query: ActivityQuery): Observable<ActivityReport> {
    return this.http.get<ActivityReport>(`/api/organizations/${orgId}/analytics/activity`, {
      params: { ...query },
    });
  }
}
