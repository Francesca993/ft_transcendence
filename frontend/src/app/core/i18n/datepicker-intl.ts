import { inject, Injectable, Provider } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDatepickerIntl } from '@angular/material/datepicker';
import { TranslocoService } from '@jsverse/transloco';

@Injectable()
class LocalDatepickerIntl extends MatDatepickerIntl {
  constructor() {
    super();
    inject(TranslocoService)
      .selectTranslateObject<Record<string, string>>('datepicker')
      .pipe(takeUntilDestroyed())
      .subscribe((labels) => {
        Object.assign(this, labels);
        this.changes.next();
      });
  }

  override formatYearRangeLabel(start: string, end: string): string {
    return this.formatYearRange(start, end);
  }
}

// MatDatepickerModule provides the default labels again wherever it is imported,
// so a component with a datepicker overrides them on itself.
export function provideDatepickerLabels(): Provider {
  return { provide: MatDatepickerIntl, useClass: LocalDatepickerIntl };
}
