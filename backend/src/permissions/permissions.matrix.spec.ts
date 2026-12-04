import { type OrgAction, canInOrg, canInSystem } from './permissions.matrix.js';

// [MODERATOR, MEMBER, GUEST]: the expected grid, written the way it is read.
const GRID: Record<OrgAction, [boolean, boolean, boolean]> = {
  'organization:read': [true, true, true],
  'organization:update': [true, false, false],
  'organization:delete': [true, false, false],
  'member:add': [true, false, false],
  'member:update': [true, false, false],
  'member:remove': [true, false, false],
  'project:read': [true, true, true],
  'project:create': [true, true, false],
  'project:update': [true, true, false],
  'project:delete': [true, false, false],
  'task:read': [true, true, true],
  'task:create': [true, true, false],
  'task:update': [true, true, false],
  'task:delete': [true, true, false],
  'comment:read': [true, true, true],
  'comment:create': [true, true, false],
  'comment:delete-own': [true, true, false],
  'comment:delete': [true, false, false],
  'attachment:read': [true, true, true],
  'attachment:create': [true, true, false],
  'attachment:delete-own': [true, true, false],
  'attachment:delete': [true, false, false],
  'analytics:read': [true, true, false],
};

describe('organization permissions', () => {
  it.each(Object.entries(GRID))('%s', (action, [moderator, member, guest]) => {
    expect(canInOrg('MODERATOR', action as OrgAction)).toBe(moderator);
    expect(canInOrg('MEMBER', action as OrgAction)).toBe(member);
    expect(canInOrg('GUEST', action as OrgAction)).toBe(guest);
  });

  it('never gives a weaker role something a stronger one lacks', () => {
    for (const [moderator, member, guest] of Object.values(GRID)) {
      expect(member && !moderator).toBe(false);
      expect(guest && !member).toBe(false);
    }
  });
});

describe('system permissions', () => {
  it.each(['user:list', 'user:update', 'user:delete'] as const)('%s is for ADMIN only', (action) => {
    expect(canInSystem('ADMIN', action)).toBe(true);
    expect(canInSystem('USER', action)).toBe(false);
  });
});
