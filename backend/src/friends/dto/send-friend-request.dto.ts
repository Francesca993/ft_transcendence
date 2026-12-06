import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class SendFriendRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  recipientId!: string;
}
