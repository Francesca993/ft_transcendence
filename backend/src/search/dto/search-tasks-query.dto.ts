import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { trim } from '../../common/transforms.js';
import { TaskStatus } from '../../generated/prisma/enums.js';

export enum TaskSortField {
  createdAt = 'createdAt',
  dueDate = 'dueDate',
  title = 'title',
}

export enum SortDirection {
  asc = 'asc',
  desc = 'desc',
}

export class SearchTasksQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Words to look for in the title or the description, in any case. A task must contain all of them. Blank means no text filter.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  @IsOptional()
  @IsUUID()
  projectId?: string;

  @ApiPropertyOptional({ description: 'Tasks due at or after this instant (ISO 8601). Tasks without a due date are left out.' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  dueFrom?: Date;

  @ApiPropertyOptional({ description: 'Tasks due at or before this instant (ISO 8601). Tasks without a due date are left out.' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  dueTo?: Date;

  @ApiPropertyOptional({ description: 'Tasks without a due date always come last when sorting by dueDate.', enum: TaskSortField })
  @IsEnum(TaskSortField)
  sort: TaskSortField = TaskSortField.createdAt;

  @ApiPropertyOptional({ enum: SortDirection })
  @IsEnum(SortDirection)
  order: SortDirection = SortDirection.desc;
}
