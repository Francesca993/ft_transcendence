import { ApiProperty } from '@nestjs/swagger';
import { OrganizationSummaryDto } from '../../auth/dto/organization-summary.dto.js';

export class MeResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty({ type: String, nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ enum: ['USER', 'ADMIN'] })
  systemRole!: 'USER' | 'ADMIN';

  @ApiProperty()
  preferredLanguage!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: () => OrganizationSummaryDto, isArray: true })
  organizations!: OrganizationSummaryDto[];
}