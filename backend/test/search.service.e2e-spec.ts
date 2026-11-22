import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { Prisma } from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { SearchTasksQueryDto, SortDirection, TaskSortField } from '../src/search/dto/search-tasks-query.dto.js';
import { SearchModule } from '../src/search/search.module.js';
import { SearchService } from '../src/search/search.service.js';

describe('SearchService with PostgreSQL', () => {
  let service: SearchService;
  let prisma: PrismaService;
  const prefix = `search-${randomUUID()}`;
  let position = 0;
  const makeUser = (suffix: string) =>
    prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: 'Test User' } });
  const makeOrgWithProjects = async (suffix: string) => {
    const org = await prisma.organization.create({ data: { name: `${prefix}-${suffix}` } });
    const alpha = await prisma.project.create({ data: { orgId: org.id, name: 'Alpha' } });
    const beta = await prisma.project.create({ data: { orgId: org.id, name: 'Beta' } });
    return { orgId: org.id, alpha: alpha.id, beta: beta.id };
  };
  const makeTask = (projectId: string, data: Partial<Prisma.TaskUncheckedCreateInput> = {}) =>
    prisma.task.create({ data: { projectId, title: 'Task', position: position++, ...data } });
  const search = (orgId: string, query: Partial<SearchTasksQueryDto> = {}) =>
    service.searchTasks(orgId, Object.assign(new SearchTasksQueryDto(), query));
  const titles = (result: { items: { title: string }[] }) => result.items.map(({ title }) => title);
  const at = (day: number) => new Date(Date.UTC(2026, 0, day));

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    const module = await Test.createTestingModule({ imports: [SearchModule] }).compile();
    await module.init();
    service = module.get(SearchService);
    prisma = module.get(PrismaService, { strict: false });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
      await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('returns the tasks of the organization, newest first, with the page and the total', async () => {
    const { orgId, alpha, beta } = await makeOrgWithProjects('default');
    await makeTask(alpha, { title: 'old', createdAt: at(1) });
    await makeTask(beta, { title: 'newest', createdAt: at(3) });
    await makeTask(alpha, { title: 'middle', createdAt: at(2) });

    const result = await search(orgId);

    expect(titles(result)).toEqual(['newest', 'middle', 'old']);
    expect(result).toMatchObject({ page: 1, pageSize: 20, total: 3 });
  });

  it('never returns a task of another organization, neither in the items nor in the total', async () => {
    const mine = await makeOrgWithProjects('isolation-mine');
    const theirs = await makeOrgWithProjects('isolation-theirs');
    const assignee = await makeUser('isolation-assignee');
    await makeTask(mine.alpha, { title: 'shared word' });
    await makeTask(theirs.alpha, { title: 'shared word', assigneeId: assignee.id, status: 'DONE', dueDate: at(10) });

    const found = await search(mine.orgId, { q: 'shared' });
    expect(titles(found)).toEqual(['shared word']);
    expect(found.total).toBe(1);
    expect((await search(mine.orgId)).total).toBe(1);

    expect(await search(mine.orgId, { projectId: theirs.alpha })).toMatchObject({ items: [], total: 0 });
    expect(await search(mine.orgId, { assigneeId: assignee.id })).toMatchObject({ items: [], total: 0 });
    expect(await search(mine.orgId, { status: 'DONE', dueFrom: at(1) })).toMatchObject({ items: [], total: 0 });
  });

  it('matches the words in the title or the description, in any case, and all of them', async () => {
    const { orgId, alpha } = await makeOrgWithProjects('text');
    await makeTask(alpha, { title: 'Fix Login page' });
    await makeTask(alpha, { title: 'Login bug', description: 'the FIX is hard' });
    await makeTask(alpha, { title: 'Other', description: 'unrelated' });

    expect(titles(await search(orgId, { q: 'fix' })).sort()).toEqual(['Fix Login page', 'Login bug']);
    expect(titles(await search(orgId, { q: 'LOGIN fix' })).sort()).toEqual(['Fix Login page', 'Login bug']);
    expect(titles(await search(orgId, { q: 'login hard' }))).toEqual(['Login bug']);
    expect(await search(orgId, { q: 'zzz' })).toMatchObject({ items: [], total: 0 });
  });

  it('treats a blank text as no text filter', async () => {
    const { orgId, alpha } = await makeOrgWithProjects('blank');
    await makeTask(alpha, { title: 'one' });
    await makeTask(alpha, { title: 'two' });

    for (const q of [undefined, '', '   ']) {
      expect((await search(orgId, { q })).total).toBe(2);
    }
  });

  it('looks for % and _ and \\ as written, not as wildcards', async () => {
    const { orgId, alpha } = await makeOrgWithProjects('wildcards');
    await makeTask(alpha, { title: '100% done' });
    await makeTask(alpha, { title: 'abc' });
    await makeTask(alpha, { title: 'under_score' });
    await makeTask(alpha, { title: 'back\\slash' });

    expect(titles(await search(orgId, { q: '%' }))).toEqual(['100% done']);
    expect(titles(await search(orgId, { q: '_' }))).toEqual(['under_score']);
    expect(titles(await search(orgId, { q: '\\' }))).toEqual(['back\\slash']);
  });

  it('filters by status, assignee, project and due date, and by all of them together', async () => {
    const { orgId, alpha, beta } = await makeOrgWithProjects('filters');
    const first = await makeUser('filters-first');
    const second = await makeUser('filters-second');
    await makeTask(alpha, { title: 'T1', status: 'TODO', assigneeId: first.id, dueDate: at(10) });
    await makeTask(beta, { title: 'T2', status: 'IN_PROGRESS', assigneeId: second.id, dueDate: at(20) });
    await makeTask(alpha, { title: 'T3', status: 'DONE', assigneeId: first.id });
    const names = async (query: Partial<SearchTasksQueryDto>) => titles(await search(orgId, query)).sort();

    expect(await names({ status: 'DONE' })).toEqual(['T3']);
    expect(await names({ assigneeId: first.id })).toEqual(['T1', 'T3']);
    expect(await names({ projectId: beta })).toEqual(['T2']);
    expect(await names({ dueFrom: at(20) })).toEqual(['T2']);
    expect(await names({ dueTo: at(10) })).toEqual(['T1']);
    expect(await names({ dueFrom: at(10), dueTo: at(20) })).toEqual(['T1', 'T2']);
    expect(await names({})).toEqual(['T1', 'T2', 'T3']);
    expect(await names({ status: 'TODO', assigneeId: first.id, projectId: alpha, dueFrom: at(1), dueTo: at(30) })).toEqual(['T1']);
    expect(await names({ status: 'TODO', assigneeId: second.id })).toEqual([]);
  });

  it('sorts by creation, title and due date in both directions, with the tasks without due date last', async () => {
    const { orgId, alpha } = await makeOrgWithProjects('sorting');
    await makeTask(alpha, { title: 'b', createdAt: at(1), dueDate: at(20) });
    await makeTask(alpha, { title: 'a', createdAt: at(2) });
    await makeTask(alpha, { title: 'c', createdAt: at(3), dueDate: at(10) });
    const order = async (sort: TaskSortField, direction: SortDirection) =>
      titles(await search(orgId, { sort, order: direction })).join('');

    expect(await order(TaskSortField.createdAt, SortDirection.desc)).toBe('cab');
    expect(await order(TaskSortField.createdAt, SortDirection.asc)).toBe('bac');
    expect(await order(TaskSortField.title, SortDirection.asc)).toBe('abc');
    expect(await order(TaskSortField.title, SortDirection.desc)).toBe('cba');
    expect(await order(TaskSortField.dueDate, SortDirection.asc)).toBe('cba');
    expect(await order(TaskSortField.dueDate, SortDirection.desc)).toBe('bca');
  });

  it('cuts pages that are disjoint and complete even when every task has the same sort value', async () => {
    const { orgId, alpha } = await makeOrgWithProjects('paging');
    const sameInstant = at(5);
    for (let index = 0; index < 7; index += 1) await makeTask(alpha, { title: `t${index}`, createdAt: sameInstant });

    const pages = await Promise.all([1, 2, 3].map((page) => search(orgId, { page, pageSize: 3 })));

    expect(pages.map(({ items }) => items.length)).toEqual([3, 3, 1]);
    expect(pages.map(({ total }) => total)).toEqual([7, 7, 7]);
    const ids = pages.flatMap(({ items }) => items.map(({ id }) => id));
    expect(new Set(ids).size).toBe(7);
    expect(ids).toEqual([...ids].sort());
    expect(await search(orgId, { page: 4, pageSize: 3 })).toMatchObject({ items: [], page: 4, total: 7 });
  });
});
