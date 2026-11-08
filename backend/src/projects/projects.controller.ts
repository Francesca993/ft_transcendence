import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { CreateProjectDto } from './dto/create-project.dto.js';
import { ProjectDto } from './dto/project.dto.js';
import { UpdateProjectDto } from './dto/update-project.dto.js';
import { ProjectsService } from './projects.service.js';

// Projects live inside an organization: the role of the user in :orgId decides what they can do (OrgPermission),
// and the service only finds a project through its own organization.
@Controller('organizations/:orgId/projects')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @OrgPermission('project:read')
  @ApiOkResponse({ type: ProjectDto, isArray: true })
  list(@Param('orgId') orgId: string) {
    return this.projects.listForOrganization(orgId);
  }

  @Post()
  @OrgPermission('project:create')
  @ApiCreatedResponse({ type: ProjectDto })
  @ApiBadRequestResponse({ description: 'Invalid name or description' })
  create(@CurrentUser() userId: string, @Param('orgId') orgId: string, @Body() input: CreateProjectDto) {
    return this.projects.create(userId, orgId, input);
  }

  @Get(':projectId')
  @OrgPermission('project:read')
  @ApiOkResponse({ type: ProjectDto })
  @ApiNotFoundResponse({ description: 'The project does not exist in this organization (PROJECT_NOT_FOUND)' })
  get(@Param('orgId') orgId: string, @Param('projectId') projectId: string) {
    return this.projects.get(orgId, projectId);
  }

  @Patch(':projectId')
  @OrgPermission('project:update')
  @ApiOkResponse({ type: ProjectDto })
  @ApiBadRequestResponse({ description: 'Invalid name or description' })
  @ApiNotFoundResponse({ description: 'The project does not exist in this organization (PROJECT_NOT_FOUND)' })
  update(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Param('projectId') projectId: string,
    @Body() input: UpdateProjectDto,
  ) {
    return this.projects.update(userId, orgId, projectId, input);
  }

  @Delete(':projectId')
  @OrgPermission('project:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Project deleted' })
  @ApiNotFoundResponse({ description: 'The project does not exist in this organization (PROJECT_NOT_FOUND)' })
  remove(@CurrentUser() userId: string, @Param('orgId') orgId: string, @Param('projectId') projectId: string) {
    return this.projects.remove(userId, orgId, projectId);
  }
}
