import { ParamMap } from '@angular/router';
import { TaskStatus } from '../../core/api/models';
import { TASK_STATUSES } from '../../core/api/tasks-api';

// Same limit as SearchTasksQueryDto.
export const SEARCH_Q_MAX = 100;

// Same bounds as PaginationQueryDto. The server uses these when the link omits them.
export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export const DEFAULT_SORT = 'createdAt' as const;
export const DEFAULT_ORDER = 'desc' as const;
export const SORTS = ['createdAt', 'dueDate', 'title'] as const;
export const ORDERS = ['asc', 'desc'] as const;
export const PAGE_SIZES = [10, 20, 50, 100] as const;

export type TaskSort = (typeof SORTS)[number];
export type SortOrder = (typeof ORDERS)[number];

export interface SearchDraft {
  org: string;
  q: string;
  status: '' | TaskStatus;
  assigneeId: string;
  projectId: string;
  dueFrom: string;
  dueTo: string;
  sort: TaskSort;
  order: SortOrder;
  pageSize: string;
}

// What the task search endpoint receives. Defaults and empty filters are absent.
export interface SearchRequest {
  q?: string;
  status?: TaskStatus;
  assigneeId?: string;
  projectId?: string;
  dueFrom?: string;
  dueTo?: string;
  sort?: TaskSort;
  order?: SortOrder;
  page?: number;
  pageSize?: number;
}

export interface ParsedSearch {
  draft: SearchDraft;
  page: number;
  request: SearchRequest;
}

const SORT_SET: readonly string[] = SORTS;
const ORDER_SET: readonly string[] = ORDERS;
const STATUS_SET: readonly string[] = TASK_STATUSES;

export function readSearch(params: ParamMap): ParsedSearch | null {
  const q = text(params.get('q'));
  if (q.length > SEARCH_Q_MAX) return null;

  const status = text(params.get('status'));
  if (status !== '' && !STATUS_SET.includes(status)) return null;

  const sort = text(params.get('sort'));
  if (sort !== '' && !SORT_SET.includes(sort)) return null;

  const order = text(params.get('order'));
  if (order !== '' && !ORDER_SET.includes(order)) return null;

  const page = readBound(params.get('page'), DEFAULT_PAGE, Number.MAX_SAFE_INTEGER);
  if (page === null) return null;

  const pageSize = readBound(params.get('pageSize'), 1, MAX_PAGE_SIZE);
  if (pageSize === null) return null;

  const dueFrom = text(params.get('dueFrom'));
  const dueTo = text(params.get('dueTo'));
  if ((dueFrom !== '' && !isInstant(dueFrom)) || (dueTo !== '' && !isInstant(dueTo))) return null;

  const assigneeId = text(params.get('assigneeId'));
  const projectId = text(params.get('projectId'));
  const resolvedPage = page ?? DEFAULT_PAGE;
  const resolvedSize = pageSize ?? DEFAULT_PAGE_SIZE;
  const resolvedSort = (sort || DEFAULT_SORT) as TaskSort;
  const resolvedOrder = (order || DEFAULT_ORDER) as SortOrder;

  const request: SearchRequest = {};
  if (q) request.q = q;
  if (status) request.status = status as TaskStatus;
  if (assigneeId) request.assigneeId = assigneeId;
  if (projectId) request.projectId = projectId;
  if (dueFrom) request.dueFrom = dueFrom;
  if (dueTo) request.dueTo = dueTo;
  if (resolvedSort !== DEFAULT_SORT) request.sort = resolvedSort;
  if (resolvedOrder !== DEFAULT_ORDER) request.order = resolvedOrder;
  if (resolvedPage !== DEFAULT_PAGE) request.page = resolvedPage;
  if (resolvedSize !== DEFAULT_PAGE_SIZE) request.pageSize = resolvedSize;

  return {
    page: resolvedPage,
    request,
    draft: {
      org: text(params.get('org')),
      q,
      status: (status || '') as '' | TaskStatus,
      assigneeId,
      projectId,
      dueFrom: dueFrom ? isoToDateInput(dueFrom) : '',
      dueTo: dueTo ? isoToDateInput(dueTo) : '',
      sort: resolvedSort,
      order: resolvedOrder,
      pageSize: String(resolvedSize),
    },
  };
}

// `dueFrom` and `dueTo` are the instants to put in the link. The form edits a local minute.
export function toQueryParams(
  draft: SearchDraft,
  page: number,
  dueFrom?: string,
  dueTo?: string,
): Record<string, string> {
  const params: Record<string, string> = {};
  const org = draft.org.trim();
  if (org) params['org'] = org;
  const q = draft.q.trim();
  if (q) params['q'] = q;
  if (draft.status) params['status'] = draft.status;
  if (draft.assigneeId) params['assigneeId'] = draft.assigneeId;
  if (draft.projectId) params['projectId'] = draft.projectId;
  if (dueFrom) params['dueFrom'] = dueFrom;
  if (dueTo) params['dueTo'] = dueTo;
  if (draft.sort !== DEFAULT_SORT) params['sort'] = draft.sort;
  if (draft.order !== DEFAULT_ORDER) params['order'] = draft.order;
  if (page > DEFAULT_PAGE) params['page'] = String(page);
  const pageSize = Number(draft.pageSize);
  if (pageSize !== DEFAULT_PAGE_SIZE) params['pageSize'] = String(pageSize);
  return params;
}

export function sameQuery(next: Record<string, string>, current: ParamMap): boolean {
  const keys = new Set<string>([...Object.keys(next), ...current.keys]);
  for (const key of keys) {
    if ((next[key] ?? null) !== current.get(key)) return false;
  }
  return true;
}

export function isoToDateInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// A chosen day becomes the start of that local day, or the end when the field is the upper bound.
export function dateInputToIso(value: string, endOfDay: boolean): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = endOfDay
    ? new Date(year, month - 1, day, 23, 59, 59, 999)
    : new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return undefined;
  }
  return date.toISOString();
}

function text(value: string | null): string {
  return value?.trim() ?? '';
}

function readBound(value: string | null, min: number, max: number): number | undefined | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') return undefined;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function isInstant(value: string): boolean {
  return !Number.isNaN(new Date(value).getTime());
}
