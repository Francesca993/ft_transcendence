import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { OrganizationSummaryDto } from '../auth/dto/organization-summary.dto.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { AddMemberDto } from './dto/add-member.dto.js';
import { ChangeRoleDto } from './dto/change-role.dto.js';
import { MemberDto } from './dto/member.dto.js';
import { MembershipDto } from './dto/membership.dto.js';
import { OrganizationDto } from './dto/organization.dto.js';
import { OrganizationInputDto } from './dto/organization-input.dto.js';
import { OrganizationsService } from './organizations.service.js';

// Every route needs a logged-in user. Those with :orgId also need a role in that organization that
// the permission matrix allows (OrgPermission).
@Controller('organizations')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  // The creator becomes the MODERATOR of the new organization.
  @Post()
  @ApiCreatedResponse({ type: OrganizationDto })
  @ApiBadRequestResponse({ description: 'Invalid name' })
  create(@CurrentUser() userId: string, @Body() input: OrganizationInputDto) {
    return this.organizations.create(userId, input.name);
  }

  @Get()
  @ApiOkResponse({ type: OrganizationSummaryDto, isArray: true, description: 'The organizations of the user, with their role' })
  list(@CurrentUser() userId: string) {
    return this.organizations.listForUser(userId);
  }

  @Get(':orgId')
  @OrgPermission('organization:read')
  @ApiOkResponse({ type: OrganizationDto })
  get(@Param('orgId') orgId: string) {
    return this.organizations.get(orgId);
  }

  @Patch(':orgId')
  @OrgPermission('organization:update')
  @ApiOkResponse({ type: OrganizationDto })
  @ApiBadRequestResponse({ description: 'Invalid name' })
  rename(@CurrentUser() userId: string, @Param('orgId') orgId: string, @Body() input: OrganizationInputDto) {
    return this.organizations.rename(userId, orgId, input.name);
  }

  @Delete(':orgId')
  @OrgPermission('organization:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Organization deleted, with its memberships and projects' })
  remove(@CurrentUser() userId: string, @Param('orgId') orgId: string) {
    return this.organizations.remove(userId, orgId);
  }

  @Get(':orgId/members')
  @OrgPermission('organization:read')
  @ApiOkResponse({ type: MemberDto, isArray: true })
  listMembers(@Param('orgId') orgId: string) {
    return this.organizations.listMembers(orgId);
  }

  @Post(':orgId/members')
  @OrgPermission('member:add')
  @ApiCreatedResponse({ type: MembershipDto })
  @ApiBadRequestResponse({ description: 'Invalid user id or role' })
  @ApiConflictResponse({ description: 'The user is already a member (MEMBER_ALREADY_EXISTS)' })
  addMember(@CurrentUser() userId: string, @Param('orgId') orgId: string, @Body() input: AddMemberDto) {
    return this.organizations.addMember(userId, orgId, input.userId, input.role);
  }

  @Patch(':orgId/members/:userId')
  @OrgPermission('member:update')
  @ApiOkResponse({ type: MembershipDto })
  @ApiBadRequestResponse({ description: 'Invalid role' })
  @ApiConflictResponse({ description: 'The last moderator cannot be demoted (LAST_MODERATOR)' })
  changeRole(@Param('orgId') orgId: string, @Param('userId') userId: string, @Body() input: ChangeRoleDto) {
    return this.organizations.changeRole(orgId, userId, input.role);
  }

  @Delete(':orgId/members/:userId')
  @OrgPermission('member:remove')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Member removed' })
  @ApiConflictResponse({ description: 'The last moderator cannot be removed (LAST_MODERATOR)' })
  removeMember(@CurrentUser() actorId: string, @Param('orgId') orgId: string, @Param('userId') userId: string) {
    return this.organizations.removeMember(actorId, orgId, userId);
  }
}
