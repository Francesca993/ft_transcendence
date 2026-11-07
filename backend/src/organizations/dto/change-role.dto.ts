import { IsEnum } from 'class-validator';
import { OrgRole } from '../../permissions/roles.js';

export class ChangeRoleDto {
  @IsEnum(OrgRole)
  role!: OrgRole;
}
