import { Body, Controller, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto.js';
import { NotificationDto, NotificationListDto } from './dto/notification.dto.js';
import { UpdateNotificationDto } from './dto/update-notification.dto.js';
import { NotificationsService } from './notifications.service.js';

// The inbox belongs to the signed-in user, across organizations. A row of someone else is not found.
@Controller('notifications')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOkResponse({ type: NotificationListDto })
  @ApiBadRequestResponse({ description: 'Invalid query (VALIDATION_ERROR)' })
  list(@CurrentUser() userId: string, @Query() query: ListNotificationsQueryDto) {
    return this.notifications.list(userId, query);
  }

  @Patch(':notificationId')
  @ApiOkResponse({ type: NotificationDto })
  @ApiBadRequestResponse({ description: 'Invalid body (VALIDATION_ERROR)' })
  @ApiNotFoundResponse({ description: 'The notification is not in this inbox (NOTIFICATION_NOT_FOUND)' })
  setRead(@CurrentUser() userId: string, @Param('notificationId') notificationId: string, @Body() body: UpdateNotificationDto) {
    return this.notifications.setRead(userId, notificationId, body.read);
  }
}
