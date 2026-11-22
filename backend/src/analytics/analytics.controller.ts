import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBearerAuth, ApiOkResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { AnalyticsService } from './analytics.service.js';
import { ActivityReportQueryDto } from './dto/activity-report-query.dto.js';
import { ActivityReportDto } from './dto/activity-report.dto.js';

// The statistics of the organization of the route, in particular they show who did what, so they are for its working members.
@Controller('organizations/:orgId/analytics')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  // Counts of the actions logged in the period in total, for each day (days without activity as zeros) and for each person.
  @Get('activity')
  @OrgPermission('analytics:read')
  @ApiOkResponse({ type: ActivityReportDto })
  @ApiBadRequestResponse({
    description: 'Invalid or repeated parameter (VALIDATION_ERROR), period reversed or too long (INVALID_RANGE), unknown time zone (INVALID_TIME_ZONE)',
  })
  activity(@Param('orgId') orgId: string, @Query() query: ActivityReportQueryDto) {
    return this.analytics.activityReport(orgId, query);
  }
}
