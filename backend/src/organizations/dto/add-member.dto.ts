import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { OrgRole } from '../../permissions/roles.js';

export class AddMemberDto {
  @IsUUID()
  userId!: string;

  // MEMBER when left out.
  @IsOptional()
  @IsEnum(OrgRole)
  role?: OrgRole;
}
