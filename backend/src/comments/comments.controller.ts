import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { CommentsService } from './comments.service.js';
import { CommentDto } from './dto/comment.dto.js';
import { CreateCommentDto } from './dto/create-comment.dto.js';

// Comments live inside a task: the role of the user in :orgId decides what they can do (OrgPermission), and the
// service finds the task, and then the comment, only through the project and organization of the route.
@Controller('organizations/:orgId/projects/:projectId/tasks/:taskId/comments')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  // Oldest first.
  @Get()
  @OrgPermission('comment:read')
  @ApiOkResponse({ type: CommentDto, isArray: true })
  @ApiNotFoundResponse({ description: 'The task does not exist in this project (TASK_NOT_FOUND)' })
  list(@Param('orgId') orgId: string, @Param('projectId') projectId: string, @Param('taskId') taskId: string) {
    return this.comments.listForTask(orgId, projectId, taskId);
  }

  @Post()
  @OrgPermission('comment:create')
  @ApiCreatedResponse({ type: CommentDto })
  @ApiBadRequestResponse({ description: 'Invalid input' })
  @ApiNotFoundResponse({ description: 'The task does not exist in this project (TASK_NOT_FOUND)' })
  create(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() { text }: CreateCommentDto,
  ) {
    return this.comments.create(userId, orgId, projectId, taskId, text);
  }

  // Members and moderators get past the guard; the service then lets through the author of the comment,
  // or a moderator for the comments of others.
  @Delete(':commentId')
  @OrgPermission('comment:delete-own')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Comment deleted' })
  @ApiForbiddenResponse({ description: 'The comment is not yours and your role does not allow deleting it (INSUFFICIENT_ROLE)' })
  @ApiNotFoundResponse({ description: 'The task or the comment does not exist here (TASK_NOT_FOUND, COMMENT_NOT_FOUND)' })
  remove(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('commentId') commentId: string,
  ) {
    return this.comments.remove(userId, orgId, projectId, taskId, commentId);
  }
}
