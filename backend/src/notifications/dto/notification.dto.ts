import { ApiProperty } from '@nestjs/swagger';

export class NotificationActorDto {
  id!: string;
  displayName!: string;
}

export class NotificationDto {
  id!: string;
  event!: string;
  @ApiProperty({ type: String, nullable: true })
  orgId!: string | null;
  entityId!: string | null;
  projectId!: string | null;
  taskId!: string | null;
  readAt!: Date | null;
  createdAt!: Date;
  actor!: NotificationActorDto | null;
}

export class NotificationListDto {
  items!: NotificationDto[];
  page!: number;
  pageSize!: number;
  total!: number;
}
