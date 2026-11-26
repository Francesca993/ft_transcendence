import { Controller, Get, Param, Post, Query, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiPayloadTooLargeResponse,
  ApiProduces,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { OrgPermission } from '../permissions/org-permission.guard.js';
import { DataToolsService, MAX_IMPORT_BYTES } from './data-tools.service.js';
import { ExportDto } from './dto/export.dto.js';
import { ImportResultDto } from './dto/import-result.dto.js';
import { TransferFormat, TransferQueryDto } from './dto/transfer-query.dto.js';

const CONTENT_TYPES: Record<TransferFormat, string> = {
  json: 'application/json; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
};

@Controller('organizations/:orgId')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
export class DataToolsController {
  constructor(private readonly data: DataToolsService) {}

  @Get('export')
  @OrgPermission('project:read')
  @ApiProduces('application/json', 'text/csv')
  @ApiExtraModels(ExportDto)
  @ApiOkResponse({
    description: 'The projects of the organization with their tasks, as a file to download',
    content: {
      'application/json': { schema: { $ref: getSchemaPath(ExportDto) } },
      'text/csv': { schema: { type: 'string' } },
    },
  })
  @ApiBadRequestResponse({ description: 'Unknown format (VALIDATION_ERROR)' })
  async export(@Param('orgId') orgId: string, @Query() { format }: TransferQueryDto) {
    const content = await this.data.exportFile(orgId, format);
    return new StreamableFile(Buffer.from(content, 'utf8'), {
      type: CONTENT_TYPES[format],
      disposition: `attachment; filename="projects.${format}"`,
    });
  }

  @Post('import')
  @OrgPermission('project:create')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_BYTES, files: 1 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } })
  @ApiCreatedResponse({ type: ImportResultDto })
  @ApiBadRequestResponse({
    description: 'Nothing was imported (IMPORT_FILE_REQUIRED, IMPORT_UNREADABLE, IMPORT_TOO_LARGE, IMPORT_INVALID with one line per problem in details)',
  })
  @ApiPayloadTooLargeResponse({ description: 'The file is larger than 2 MiB' })
  import(
    @CurrentUser() userId: string,
    @Param('orgId') orgId: string,
    @Query() { format }: TransferQueryDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.data.importFile(userId, orgId, format, file?.buffer);
  }
}
