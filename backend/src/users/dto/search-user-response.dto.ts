import { ApiProperty } from '@nestjs/swagger';
import { FriendUserDto, RELATIONSHIP_STATUSES, type RelationshipStatus } from '../../friends/dto/friendship-response.dto.js';

export class SearchUserResponseDto extends FriendUserDto {
  @ApiProperty({ enum: [...RELATIONSHIP_STATUSES] })
  relationshipStatus!: RelationshipStatus;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  friendRequestId!: string | null;
}
