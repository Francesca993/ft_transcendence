import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type SearchTasksQueryDto, SortDirection, TaskSortField } from './dto/search-tasks-query.dto.js';

// Prisma passes `contains` to LIKE as it is, so `%`, `_` and `\` would act as wildcards.
const escapeLike = (word: string) => word.replace(/[\\%_]/g, '\\$&');

// Every word of the text must appear in the title or in the description.
const textFilter = (q: string | undefined): Prisma.TaskWhereInput[] =>
  (q?.split(/\s+/) ?? [])
    .filter((word) => word !== '')
    .map(escapeLike)
    .map((word) => ({
      OR: [{ title: { contains: word, mode: 'insensitive' } }, { description: { contains: word, mode: 'insensitive' } }],
    }));

// `id` breaks the ties, so a page boundary never repeats or skips a task that shares the sort value.
const orderBy = (sort: TaskSortField, order: SortDirection): Prisma.TaskOrderByWithRelationInput[] => {
  const primary: Prisma.TaskOrderByWithRelationInput =
    sort === TaskSortField.dueDate ? { dueDate: { sort: order, nulls: 'last' } } : sort === TaskSortField.title ? { title: order } : { createdAt: order };
  return [primary, { id: SortDirection.asc }];
};

// Search is per organization: the list and the total share one filter that always holds the organization, so a
// project or an assignee of another organization only gives an empty page. Who may search is decided by the guard.
@Injectable()
export class SearchService {
  constructor(private readonly prisma: PrismaService) {}

  async searchTasks(orgId: string, query: SearchTasksQueryDto) {
    const where: Prisma.TaskWhereInput = {
      project: { orgId, id: query.projectId },
      status: query.status,
      assigneeId: query.assigneeId,
      dueDate: { gte: query.dueFrom, lte: query.dueTo },
      AND: textFilter(query.q),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.task.findMany({ where, orderBy: orderBy(query.sort, query.order), skip: query.skip(), take: query.pageSize }),
      this.prisma.task.count({ where }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }
}
