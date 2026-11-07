import { NotFoundException } from '@nestjs/common';

export const organizationNotFound = () =>
  new NotFoundException({ code: 'ORGANIZATION_NOT_FOUND', message: 'Organization not found' });
