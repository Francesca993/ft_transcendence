import type { OrgRole } from '../../permissions/roles.js';

export class MemberDto {
  userId!: string;
  displayName!: string;
  avatarUrl!: string | null;
  role!: OrgRole;
  joinedAt!: Date;
}
