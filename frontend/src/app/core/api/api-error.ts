import { HttpErrorResponse } from '@angular/common/http';

export function apiErrorKey(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      return 'errors.NETWORK';
    }
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string') {
      return `errors.${code}`;
    }
  }
  return 'errors.UNKNOWN';
}
