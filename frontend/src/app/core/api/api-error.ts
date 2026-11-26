import { HttpErrorResponse } from '@angular/common/http';

const BY_STATUS: Record<number, string> = {
  401: 'UNAUTHORIZED',
  403: 'INSUFFICIENT_ROLE',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
};

export function apiErrorKey(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'errors.NETWORK';
    }
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string') {
      return `errors.${code}`;
    }
    const fallback = BY_STATUS[error.status];
    if (fallback) {
      return `errors.${fallback}`;
    }
  }
  return 'errors.UNKNOWN';
}
