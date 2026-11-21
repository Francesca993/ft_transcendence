import { NotFoundException } from '@nestjs/common';

export const organizationNotFound = () =>
  new NotFoundException({ code: 'ORGANIZATION_NOT_FOUND', message: 'Organization not found' });

export const projectNotFound = () => new NotFoundException({ code: 'PROJECT_NOT_FOUND', message: 'Project not found' });

export const taskNotFound = () => new NotFoundException({ code: 'TASK_NOT_FOUND', message: 'Task not found' });
