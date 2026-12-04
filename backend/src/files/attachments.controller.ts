import { Controller, Delete, Get, Header, HttpCode, HttpStatus, Param, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { ATTACHMENT_MIMES, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK } from './attachment-types.js';
import { AttachmentsService } from './attachments.service.js';
import { AttachmentContentQueryDto } from './dto/attachment-content-query.dto.js';
import { AttachmentDto } from './dto/attachment.dto.js';

// Attachments live inside a task. The role in :orgId decides who gets past the guard, and the service finds the
// task, then the attachment, only through the project and organization of the route.
@Controller('organizations/:orgId/projects/:projectId/tasks/:taskId/attachments')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class AttachmentsController {
  constructor(private readonly attachments: AttachmentsService) {}

  @Get()
  @OrgPermission('attachment:read')
  @ApiOkResponse({ type: AttachmentDto, isArray: true })
  @ApiNotFoundResponse({ description: 'The task does not exist in this project (TASK_NOT_FOUND)' })
  list(@Param('orgId') orgId: string, @Param('projectId') projectId: string, @Param('taskId') taskId: string) {
    return this.attachments.list(orgId, projectId, taskId);
  }

  @Post()
  @OrgPermission('attachment:create')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiCreatedResponse({ type: AttachmentDto })
  @ApiBadRequestResponse({ description: 'Missing file or type not allowed (ATTACHMENT_REQUIRED, ATTACHMENT_TYPE_NOT_ALLOWED)' })
  @ApiConflictResponse({ description: `The task already has ${MAX_ATTACHMENTS_PER_TASK} attachments (ATTACHMENT_LIMIT)` })
  @ApiPayloadTooLargeResponse({ description: 'The file is larger than 10 MiB (PAYLOAD_TOO_LARGE)' })
  @ApiNotFoundResponse({ description: 'The task does not exist in this project (TASK_NOT_FOUND)' })
  create(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.attachments.create(userId, orgId, projectId, taskId, file);
  }

  // Inline so a client can preview the image or PDF. download=true sets Content-Disposition to attachment.
  // The bytes belong to a user, so the browser must not sniff them into a page of this origin.
  @Get(':attachmentId/content')
  @OrgPermission('attachment:read')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', 'sandbox')
  @ApiProduces(...ATTACHMENT_MIMES)
  @ApiOkResponse({
    description: 'The file bytes. Inline unless download=true',
    headers: {
      'X-Content-Type-Options': { description: 'nosniff. The body is user content', schema: { type: 'string', example: 'nosniff' } },
      'Content-Security-Policy': { description: 'sandbox. The body must not run as a page of this origin', schema: { type: 'string', example: 'sandbox' } },
    },
    content: Object.fromEntries(ATTACHMENT_MIMES.map((mime) => [mime, { schema: { type: 'string', format: 'binary' } }])),
  })
  @ApiBadRequestResponse({ description: 'Invalid query (VALIDATION_ERROR)' })
  @ApiNotFoundResponse({ description: 'The task or the attachment does not exist here (TASK_NOT_FOUND, ATTACHMENT_NOT_FOUND)' })
  content(
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
    @Query() { download }: AttachmentContentQueryDto,
  ) {
    return this.attachments.content(orgId, projectId, taskId, attachmentId, download === true);
  }

  @Delete(':attachmentId')
  @OrgPermission('attachment:delete-own')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Attachment deleted' })
  @ApiNotFoundResponse({ description: 'The task or the attachment does not exist here (TASK_NOT_FOUND, ATTACHMENT_NOT_FOUND)' })
  remove(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.attachments.remove(userId, orgId, projectId, taskId, attachmentId);
  }
}
