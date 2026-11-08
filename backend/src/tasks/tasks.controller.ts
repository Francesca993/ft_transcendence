import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { CreateTaskDto } from './dto/create-task.dto.js';
import { MoveTaskDto } from './dto/move-task.dto.js';
import { TaskDto } from './dto/task.dto.js';
import { UpdateTaskDto } from './dto/update-task.dto.js';
import { TasksService } from './tasks.service.js';

// Tasks live inside a project of an organization: the role of the user in :orgId decides what they can do
// (OrgPermission), and the service only finds a task through its own project and organization.
@Controller('organizations/:orgId/projects/:projectId/tasks')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  // In board order: by column (TODO, IN_PROGRESS, DONE), then by position.
  @Get()
  @OrgPermission('task:read')
  @ApiOkResponse({ type: TaskDto, isArray: true })
  @ApiNotFoundResponse({ description: 'The project does not exist in this organization (PROJECT_NOT_FOUND)' })
  list(@Param('orgId') orgId: string, @Param('projectId') projectId: string) {
    return this.tasks.listForProject(orgId, projectId);
  }

  @Post()
  @OrgPermission('task:create')
  @ApiCreatedResponse({ type: TaskDto })
  @ApiBadRequestResponse({ description: 'Invalid input, or the assignee is not a member (ASSIGNEE_NOT_MEMBER)' })
  @ApiNotFoundResponse({ description: 'The project does not exist in this organization (PROJECT_NOT_FOUND)' })
  create(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() input: CreateTaskDto,
  ) {
    return this.tasks.create(userId, orgId, projectId, input);
  }

  @Get(':taskId')
  @OrgPermission('task:read')
  @ApiOkResponse({ type: TaskDto })
  @ApiNotFoundResponse({ description: 'The task does not exist in this project (TASK_NOT_FOUND)' })
  get(@Param('orgId') orgId: string, @Param('projectId') projectId: string, @Param('taskId') taskId: string) {
    return this.tasks.get(orgId, projectId, taskId);
  }

  @Patch(':taskId')
  @OrgPermission('task:update')
  @ApiOkResponse({ type: TaskDto })
  @ApiBadRequestResponse({ description: 'Invalid input, or the assignee is not a member (ASSIGNEE_NOT_MEMBER)' })
  @ApiNotFoundResponse({ description: 'The task does not exist in this project (TASK_NOT_FOUND)' })
  @ApiConflictResponse({ description: 'The task was changed by someone else since that version (TASK_VERSION_CONFLICT)' })
  update(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() { version, ...changes }: UpdateTaskDto,
  ) {
    return this.tasks.update(userId, orgId, projectId, taskId, version, changes);
  }

  // Moves the task to a column and a place in it, and renumbers the other tasks of that column.
  @Patch(':taskId/move')
  @OrgPermission('task:update')
  @ApiOkResponse({ type: TaskDto })
  @ApiBadRequestResponse({ description: 'Invalid status or position' })
  @ApiNotFoundResponse({ description: 'The project or the task does not exist here (PROJECT_NOT_FOUND, TASK_NOT_FOUND)' })
  @ApiConflictResponse({ description: 'The task was changed by someone else since that version (TASK_VERSION_CONFLICT)' })
  move(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
    @Body() { version, status, position }: MoveTaskDto,
  ) {
    return this.tasks.move(userId, orgId, projectId, taskId, version, { status, position });
  }

  @Delete(':taskId')
  @OrgPermission('task:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Task deleted' })
  @ApiNotFoundResponse({ description: 'The task does not exist in this project (TASK_NOT_FOUND)' })
  remove(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Param('taskId') taskId: string,
  ) {
    return this.tasks.remove(userId, orgId, projectId, taskId);
  }
}
