import { IsEnum, IsInt, Max, Min } from 'class-validator';
import { TaskStatus } from '../../generated/prisma/enums.js';

export class MoveTaskDto {
  @IsInt()
  @Min(1)
  @Max(2147483647)
  version!: number;

  @IsEnum(TaskStatus)
  status!: TaskStatus;

  // Where the task ends up in that column, counting from 0; past the end means last.
  @IsInt()
  @Min(0)
  @Max(2147483647)
  position!: number;
}
