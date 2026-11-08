import { Transform, Type } from 'class-transformer';
import { IsDate, IsEnum, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { trim } from '../../common/transforms.js';
import { TaskStatus } from '../../generated/prisma/enums.js';

export class CreateTaskDto {
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  dueDate?: Date;

  // Must be a member of the organization.
  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  // The column the task starts in; it goes at the end of it. TODO if missing.
  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;
}
