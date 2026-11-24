import { BadRequestException } from '@nestjs/common';
import { PaginationQueryDto } from '../dto/pagination.dto.js';
import { createValidationPipe } from './validation.pipe.js';

const validate = (value: object) =>
  createValidationPipe().transform(value, { type: 'query', metatype: PaginationQueryDto });

describe('validation pipe with PaginationQueryDto', () => {
  it('applies the defaults', async () => {
    const dto = await validate({});
    expect(dto).toMatchObject({ page: 1, pageSize: 20 });
    expect(dto.skip()).toBe(0);
  });

  it('converts query strings to numbers and computes skip', async () => {
    const dto = await validate({ page: '3', pageSize: '10' });
    expect(dto).toMatchObject({ page: 3, pageSize: 10 });
    expect(dto.skip()).toBe(20);
  });

  it('ignores skip: the offset is computed from page and pageSize', async () => {
    expect((await validate({ skip: '5' })).skip()).toBe(0);
  });

  it('rejects a page size above the limit with a stable code and details', async () => {
    const error = await validate({ pageSize: '1000' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: ['pageSize must not be greater than 100'],
    });
  });

  it('rejects properties that are not declared', async () => {
    await expect(validate({ foo: 'bar' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
