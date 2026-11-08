import { Transform, Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { trim } from '../../common/transforms.js';

// `version` is the one the client last read: if the task changed meanwhile the update is refused with 409.
// The other fields are optional; a missing field stays as it is, `null` clears description, due date and assignee.
// The column and the place in it change only through the move route.
export class UpdateTaskDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  version!: number;

  @Transform(trim)
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  dueDate?: Date | null;

  @IsOptional()
  @IsUUID()
  assigneeId?: string | null;
}
