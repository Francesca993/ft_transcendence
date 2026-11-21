import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiOkResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { SearchTasksQueryDto } from './dto/search-tasks-query.dto.js';
import { SearchTasksResultDto } from './dto/search-tasks-result.dto.js';
import { SearchService } from './search.service.js';

// Search looks only inside the organization of the route: whoever may read its tasks may search them
@Controller('organizations/:orgId/search')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class SearchController {
  constructor(private readonly search: SearchService) {}

  // Newest first unless `sort` and `order` say otherwise; the pages are made of `page` and `pageSize`
  @Get('tasks')
  @OrgPermission('task:read')
  @ApiOkResponse({ type: SearchTasksResultDto })
  @ApiBadRequestResponse({ description: 'Invalid or repeated query parameter, or a parameter that does not exist' })
  tasks(@Param('orgId') orgId: string, @Query() query: SearchTasksQueryDto) {
    return this.search.searchTasks(orgId, query);
  }
}
