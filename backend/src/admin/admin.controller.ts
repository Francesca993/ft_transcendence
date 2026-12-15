import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { SystemPermission } from '../permissions/system-permission.guard.js';
import { UsersService } from '../users/users.service.js';
import { AdminService } from './admin.service.js';
import { AdminUserDto, AdminUserListDto } from './dto/admin-user.dto.js';
import { ListUsersQueryDto } from './dto/list-users-query.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';

@Controller('admin/users')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly users: UsersService,
  ) {}

  @Get()
  @SystemPermission('user:list')
  @ApiOkResponse({ type: AdminUserListDto })
  @ApiBadRequestResponse({ description: 'Invalid query (VALIDATION_ERROR)' })
  list(@Query() query: ListUsersQueryDto) {
    return this.admin.listUsers(query);
  }

  @Patch(':userId')
  @SystemPermission('user:update')
  @ApiOkResponse({ type: AdminUserDto })
  @ApiBadRequestResponse({ description: 'Invalid body (VALIDATION_ERROR), or no field to update' })
  @ApiNotFoundResponse({ description: 'User not found (USER_NOT_FOUND)' })
  @ApiConflictResponse({ description: 'The last admin cannot lose the role (LAST_ADMIN)' })
  update(@Param('userId') userId: string, @Body() body: UpdateUserDto) {
    return this.admin.updateUser(userId, body);
  }

  @Delete(':userId')
  @SystemPermission('user:delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'The account is deleted and its connections are closed' })
  @ApiNotFoundResponse({ description: 'User not found' })
  @ApiConflictResponse({
    description: 'The last admin (LAST_ADMIN), or the only moderator of an organization (LAST_MODERATOR)',
  })
  remove(@Param('userId') userId: string) {
    return this.users.deleteUser(userId);
  }
}
