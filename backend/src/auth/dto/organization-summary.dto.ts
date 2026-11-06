import { ApiProperty } from '@nestjs/swagger';

export class OrganizationSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ enum: ['MODERATOR', 'MEMBER', 'GUEST'] })
  role!: 'MODERATOR' | 'MEMBER' | 'GUEST';
}