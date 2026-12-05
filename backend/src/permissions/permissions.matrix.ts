import type { OrgRole, SystemRole } from './roles.js';

const ALL: readonly OrgRole[] = ['MODERATOR', 'MEMBER', 'GUEST'];
const WORKERS: readonly OrgRole[] = ['MODERATOR', 'MEMBER'];
const MODERATOR_ONLY: readonly OrgRole[] = ['MODERATOR'];
const ADMIN_ONLY: readonly SystemRole[] = ['ADMIN'];

// Who can do what inside an organization. Creating an organization is not here:
// the creator has no membership yet, and becomes its MODERATOR.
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
  'task:update': WORKERS, // moving and assigning included
  'task:delete': WORKERS,
  'comment:read': ALL,
  'comment:create': WORKERS,
  'comment:delete-own': WORKERS, // what the delete route lets through: the comments service then accepts only the author, or a role that can 'comment:delete'
  'comment:delete': MODERATOR_ONLY, // other people's comments
  'attachment:read': ALL,
  'attachment:create': WORKERS,
  'attachment:delete-own': WORKERS, // what the delete route lets through: the service then accepts only the uploader, or a role that can 'attachment:delete'
  'attachment:delete': MODERATOR_ONLY,
  'analytics:read': WORKERS, // numbers per person: for who works in the organization, not for guests
} as const satisfies Record<string, readonly OrgRole[]>;

// Who can manage the users of the whole app. Own profile and public profiles are not role-based.
const SYSTEM_MATRIX = {
  'user:list': ADMIN_ONLY,
  'user:update': ADMIN_ONLY,
  'user:delete': ADMIN_ONLY,
} as const satisfies Record<string, readonly SystemRole[]>;

export type OrgAction = keyof typeof ORG_MATRIX;
export type SystemAction = keyof typeof SYSTEM_MATRIX;

export const canInOrg = (role: OrgRole, action: OrgAction): boolean => ORG_MATRIX[action].includes(role);

export const canInSystem = (role: SystemRole, action: SystemAction): boolean =>
  SYSTEM_MATRIX[action].includes(role);
