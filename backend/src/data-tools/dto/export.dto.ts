import { TaskStatus } from '../../generated/prisma/enums.js';

export class ExportedTaskDto {
  title!: string;
  description!: string | null;
  status!: TaskStatus;
  // ISO 8601 in UTC.
  dueDate!: string | null;
  assigneeId!: string | null;
}

export class ExportedProjectDto {
  name!: string;
  description!: string | null;
  // Column by column, in board order.
  tasks!: ExportedTaskDto[];
}

export class ExportDto {
  projects!: ExportedProjectDto[];
}
