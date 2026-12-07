import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { FriendDto, FriendRequestListItemDto, FriendshipResponseDto } from './dto/friendship-response.dto.js';
import { SendFriendRequestDto } from './dto/send-friend-request.dto.js';
import { FriendsService } from './friends.service.js';

@Controller('friends')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class FriendsController {
  constructor(private readonly friends: FriendsService) { }

  @Post('requests')
  @ApiCreatedResponse({ type: FriendshipResponseDto })
  @ApiNotFoundResponse({ description: 'Recipient not found' })
  @ApiConflictResponse({ description: 'The pair already has a friendship or a pending request' })
  sendRequest(@CurrentUser() userId: string, @Body() body: SendFriendRequestDto) {
    return this.friends.sendRequest(userId, body.recipientId);
  }

  @Get('requests/received')
  @ApiOkResponse({ type: FriendRequestListItemDto, isArray: true })
  listReceived(@CurrentUser() userId: string) {
    return this.friends.listReceived(userId);
  }

  @Get('requests/sent')
  @ApiOkResponse({ type: FriendRequestListItemDto, isArray: true })
  listSent(@CurrentUser() userId: string) {
    return this.friends.listSent(userId);
  }

  @Patch('requests/:requestId/accept')
  @ApiOkResponse({ type: FriendshipResponseDto })
  @ApiNotFoundResponse({ description: 'Pending request for the current user not found' })
  acceptRequest(@CurrentUser() userId: string, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.friends.acceptRequest(userId, requestId);
  }

  @Delete('requests/:requestId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({
    description: 'Pending request cancelled by the sender or rejected by the recipient',
  })
  @ApiNotFoundResponse({ description: 'Pending request for the current user not found' })
  deletePendingRequest(@CurrentUser() userId: string, @Param('requestId', ParseUUIDPipe) requestId: string) {
    return this.friends.deletePendingRequest(userId, requestId);
  }

  @Get()
  @ApiOkResponse({ type: FriendDto, isArray: true })
  listFriends(@CurrentUser() userId: string) {
    return this.friends.listFriends(userId);
  }

  @Delete(':friendId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'Friendship for the current user not found' })
  removeFriend(@CurrentUser() userId: string, @Param('friendId', ParseUUIDPipe) friendId: string) {
    return this.friends.removeFriend(userId, friendId);
  }
}
