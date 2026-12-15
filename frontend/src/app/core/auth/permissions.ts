import { OrgRole, SystemRole } from '../api/models';

const ALL: readonly OrgRole[] = ['MODERATOR', 'MEMBER', 'GUEST'];
const WORKERS: readonly OrgRole[] = ['MODERATOR', 'MEMBER'];
const MODERATOR_ONLY: readonly OrgRole[] = ['MODERATOR'];
const ADMIN_ONLY: readonly SystemRole[] = ['ADMIN'];

// Copy of ORG_MATRIX in backend/src/permissions/permissions.matrix.ts: keep the two in sync.
// It only decides what the interface shows; the server checks every request anyway.
const ORG_MATRIX = {
  'organization:read': ALL,
  'organization:update': MODERATOR_ONLY,
  'organization:delete': MODERATOR_ONLY,
  'member:add': MODERATOR_ONLY,
  'member:update': MODERATOR_ONLY,
  'member:remove': MODERATOR_ONLY,
  'project:read': ALL,
  'project:create': WORKERS,
  'project:update': WORKERS,
  'project:delete': MODERATOR_ONLY,
  'task:read': ALL,
  'task:create': WORKERS,
  'task:update': WORKERS,
  'task:delete': WORKERS,
  'comment:read': ALL,
  'comment:create': WORKERS,
  'comment:delete-own': WORKERS,
  'comment:delete': MODERATOR_ONLY,
  'analytics:read': WORKERS,
  'attachment:read': ALL,
  'attachment:create': WORKERS,
  'attachment:delete-own': WORKERS,
  'attachment:delete': MODERATOR_ONLY,
} as const satisfies Record<string, readonly OrgRole[]>;

const SYSTEM_MATRIX = {
  'user:list': ADMIN_ONLY,
  'user:update': ADMIN_ONLY,
  'user:delete': ADMIN_ONLY,
} as const satisfies Record<string, readonly SystemRole[]>;

export type OrgAction = keyof typeof ORG_MATRIX;

export type SystemAction = keyof typeof SYSTEM_MATRIX;

export const ORG_ROLES: readonly OrgRole[] = ALL;

export const SYSTEM_ROLES: readonly SystemRole[] = ['USER', 'ADMIN'];

export function canInOrg(role: OrgRole | null | undefined, action: OrgAction): boolean {
  return role != null && ORG_MATRIX[action].includes(role);
}

export function canInSystem(role: SystemRole | null | undefined, action: SystemAction): boolean {
  return role != null && SYSTEM_MATRIX[action].includes(role);
}
