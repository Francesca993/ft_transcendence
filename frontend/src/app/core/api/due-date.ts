export function dueDateToApi(day: Date | null): string | null {
  if (!day) {
    return null;
  }
  return new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())).toISOString();
}

export function dueDateFromApi(value: string | null): Date | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function isOverdue(value: string | null, now = new Date()): boolean {
  if (!value) {
    return false;
  }
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(value).getTime() < today;
}
