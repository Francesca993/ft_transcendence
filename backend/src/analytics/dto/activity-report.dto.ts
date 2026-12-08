export class TaskStateCountsDto {
  tasksTodo!: number;
  tasksStarted!: number;
  tasksCompleted!: number;
}

export class ActivityCountsDto extends TaskStateCountsDto {
  // Every action in the log, whatever it is.
  activities!: number;
  tasksCreated!: number;
  commentsCreated!: number;
}

export class DailyActivityDto extends ActivityCountsDto {
  // The day in the requested time zone, as YYYY-MM-DD.
  date!: string;
}

export class UserActivityDto extends ActivityCountsDto {
  // Both are null for the actions of an account that was deleted.
  userId!: string | null;
  displayName!: string | null;
}

export class ActivityReportDto {
  from!: Date;
  to!: Date;
  timeZone!: string;
  totals!: ActivityCountsDto;
  // Every day of the period, those without activity too, oldest first.
  byDay!: DailyActivityDto[];
  // Most active first.
  byUser!: UserActivityDto[];
  unassigned!: TaskStateCountsDto;
}
