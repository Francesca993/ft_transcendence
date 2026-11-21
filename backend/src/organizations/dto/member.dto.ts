import type { OrgRole } from '../../permissions/roles.js';

export class MemberDto {
  userId!: string;
  displayName!: string;
  avatarUrl!: string;
  role!: OrgRole;
  joinedAt!: Date;
}
