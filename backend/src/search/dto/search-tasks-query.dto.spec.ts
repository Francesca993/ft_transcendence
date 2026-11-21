import { BadRequestException } from '@nestjs/common';
import { createValidationPipe } from '../../common/pipes/validation.pipe.js';
import { SearchTasksQueryDto } from './search-tasks-query.dto.js';

const uuid = '3f2b9c1e-8a4d-4c55-9b0e-1d2f3a4b5c6d';
const validate = async (value: object) =>
  (await createValidationPipe().transform(value, { type: 'query', metatype: SearchTasksQueryDto })) as SearchTasksQueryDto;

describe('task search query', () => {
  it('searches the newest tasks first, 20 per page, when nothing is asked', async () => {
    expect(await validate({})).toMatchObject({ page: 1, pageSize: 20, sort: 'createdAt', order: 'desc' });
  });

  it('reads every parameter from the query string, turning numbers and dates into values', async () => {
    const query = await validate({
      q: '  fix login ',
      status: 'DONE',
      assigneeId: uuid,
      projectId: uuid,
      dueFrom: '2026-12-01T00:00:00.000Z',
      dueTo: '2026-12-31T23:59:59.999Z',
      sort: 'dueDate',
      order: 'asc',
      page: '3',
      pageSize: '50',
    });

    expect(query).toMatchObject({
      q: 'fix login',
      status: 'DONE',
      assigneeId: uuid,
      projectId: uuid,
      dueFrom: new Date('2026-12-01T00:00:00.000Z'),
      dueTo: new Date('2026-12-31T23:59:59.999Z'),
      sort: 'dueDate',
      order: 'asc',
      page: 3,
      pageSize: 50,
    });
    expect(query.skip()).toBe(100);
  });

  it('turns a blank text into an empty one', async () => {
    expect(await validate({ q: '   ' })).toMatchObject({ q: '' });
  });

  it('ignores skip: the offset only comes from page and pageSize', async () => {
    expect((await validate({ skip: '500' })).skip()).toBe(0);
  });

  it('accepts the longest text', async () => {
    await expect(validate({ q: 'x'.repeat(100) })).resolves.toBeDefined();
  });

  it.each([
    { q: 'x'.repeat(101) },
    { q: ['a', 'b'] },
    { status: 'ARCHIVED' },
    { status: ['TODO', 'DONE'] },
    { assigneeId: 'x' },
    { projectId: 'x' },
    { dueFrom: 'tomorrow' },
    { dueTo: ['2026-01-01', '2026-01-02'] },
    { sort: 'password' },
    { sort: ['title', 'dueDate'] },
    { order: 'sideways' },
    { page: 0 },
    { pageSize: 101 },
    { orgId: 'injected' },
  ])('rejects invalid, repeated or unknown parameters: %j', async (override) => {
    await expect(validate(override)).rejects.toBeInstanceOf(BadRequestException);
  });
});
