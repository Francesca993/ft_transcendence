import type { TaskStatus } from '../../generated/prisma/enums.js';

export class TaskDto {
  id!: string;
  projectId!: string;
  title!: string;
  description!: string | null;
  status!: TaskStatus;
  dueDate!: Date | null;
  assigneeId!: string | null;
  position!: number;
  version!: number;
  createdAt!: Date;
}
