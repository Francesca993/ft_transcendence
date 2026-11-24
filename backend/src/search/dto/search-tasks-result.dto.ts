import type { Paginated } from '../../common/dto/pagination.dto.js';
import { TaskDto } from '../../tasks/dto/task.dto.js';

export class SearchTasksResultDto implements Paginated<TaskDto> {
  items!: TaskDto[];
  page!: number;
  pageSize!: number;
  // All the tasks that match, not only the ones of this page.
  total!: number;
}
