import { ApiProperty } from '@nestjs/swagger';

export const RELATIONSHIP_STATUSES = [
  'NONE',
  'REQUEST_SENT',
  'REQUEST_RECEIVED',
  'FRIENDS',
] as const;

export type RelationshipStatus = (typeof RELATIONSHIP_STATUSES)[number];

export class FriendUserDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  displayName!: string;

  @ApiProperty()
  avatarUrl!: string;
}

export class FriendDto extends FriendUserDto {
  @ApiProperty()
  online!: boolean;
}

export class FriendRequestListItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ type: FriendUserDto })
  user!: FriendUserDto;
}

export class FriendshipResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  requesterId!: string;

  @ApiProperty({ format: 'uuid' })
  recipientId!: string;

  @ApiProperty({ enum: ['PENDING', 'ACCEPTED'] })
  status!: 'PENDING' | 'ACCEPTED';

  @ApiProperty()
  createdAt!: Date;
}
