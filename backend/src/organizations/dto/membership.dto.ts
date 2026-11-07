import type { OrgRole } from '../../permissions/roles.js';

export class MembershipDto {
  userId!: string;
  orgId!: string;
  role!: OrgRole;
  joinedAt!: Date;
}
