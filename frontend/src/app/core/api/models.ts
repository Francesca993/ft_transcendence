export type SystemRole = 'USER' | 'ADMIN';
export type OrgRole = 'MODERATOR' | 'MEMBER' | 'GUEST';
export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'DONE';

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  systemRole: SystemRole;
  preferredLanguage: string;
  createdAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  createdAt: string;
  role: OrgRole;
}

export interface Me extends User {
  organizations: OrganizationSummary[];
}

export interface Organization {
  id: string;
  name: string;
  createdAt: string;
}

export interface Member {
  userId: string;
  displayName: string;
  avatarUrl: string;
  role: OrgRole;
  joinedAt: string;
}

export interface Membership {
  userId: string;
  orgId: string;
  role: OrgRole;
  joinedAt: string;
}

// What GET /api/users/search returns for each user: only public fields.
export interface UserSearchResult {
  id: string;
  displayName: string;
  avatarUrl: string;
  relationshipStatus: 'NONE' | 'REQUEST_SENT' | 'REQUEST_RECEIVED' | 'FRIENDS';
  friendRequestId: string | null;
}

export type FriendUser = Pick<UserSearchResult, 'id' | 'displayName' | 'avatarUrl'>;
export interface Friend extends FriendUser {
  online: boolean;
}
export interface FriendRequest {
  id: string;
  createdAt: string;
  user: FriendUser;
}
export interface Friendship {
  id: string;
  requesterId: string;
  recipientId: string;
  status: 'PENDING' | 'ACCEPTED';
  createdAt: string;
}

export interface Project {
  id: string;
  orgId: string;
  name: string;
  description: string | null;
  createdAt: string;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TaskStatus;
  dueDate: string | null;
  assigneeId: string | null;
  position: number;
  version: number;
  createdAt: string;
}

export interface TaskComment {
  id: string;
  taskId: string;
  text: string;
  createdAt: string;
  author: { id: string; displayName: string } | null;
}

export interface TaskAttachment {
  id: string;
  taskId: string;
  fileName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  uploader: { id: string; displayName: string } | null;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AppNotification {
  id: string;
  event: string;
  orgId: string | null;
  entityId: string | null;
  projectId: string | null;
  taskId: string | null;
  readAt: string | null;
  createdAt: string;
  actor: { id: string; displayName: string } | null;
}

export interface NotificationPage {
  items: AppNotification[];
  page: number;
  pageSize: number;
  total: number;
}
