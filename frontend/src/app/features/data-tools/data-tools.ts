import { Component, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import { Session } from '../../core/auth/session';
import { apiErrorKey } from '../../core/api/api-error';
import { DataToolsApi, ImportResult, MAX_IMPORT_BYTES, TransferFormat } from './data-tools-api';

const ROLES_THAT_IMPORT = ['MODERATOR', 'MEMBER'];

@Component({
  imports: [
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
  selector: 'app-data-tools',
  styleUrl: './data-tools.scss',
  templateUrl: './data-tools.html',
})
export class DataTools {
  private readonly api = inject(DataToolsApi);
  protected readonly session = inject(Session);

  protected readonly formats: TransferFormat[] = ['json', 'csv'];
  protected readonly maxMb = MAX_IMPORT_BYTES / (1024 * 1024);

  protected readonly organizations = computed(() => this.session.user()?.organizations ?? []);
  protected readonly orgId = signal<string>('');
  protected readonly organization = computed(() =>
    this.organizations().find((org) => org.id === this.orgId()),
  );
  protected readonly canImport = computed(() =>
    ROLES_THAT_IMPORT.includes(this.organization()?.role ?? ''),
  );

  protected readonly exportFormat = signal<TransferFormat>('json');
  protected readonly exporting = signal(false);
  protected readonly exportErrorKey = signal<string | null>(null);

  protected readonly importFormat = signal<TransferFormat>('json');
  protected readonly file = signal<File | null>(null);
  protected readonly fileErrorKey = signal<string | null>(null);
  protected readonly importing = signal(false);
  protected readonly progress = signal(0);
  protected readonly importErrorKey = signal<string | null>(null);
  protected readonly problems = signal<string[]>([]);
  protected readonly result = signal<ImportResult | null>(null);

  constructor() {
    // Reload the profile so organizations created or joined since login are listed.
    this.session.loadUser().subscribe({
      next: (user) => this.orgId.set(this.orgId() || (user.organizations[0]?.id ?? '')),
      error: () => {},
    });
  }

  protected selectOrganization(id: string): void {
    this.orgId.set(id);
    this.resetImport();
    this.exportErrorKey.set(null);
  }

  protected exportFile(): void {
    const orgId = this.orgId();
    if (!orgId || this.exporting()) {
      return;
    }
    const format = this.exportFormat();
    this.exporting.set(true);
    this.exportErrorKey.set(null);
    this.api.export(orgId, format).subscribe({
      next: (blob) => {
        this.exporting.set(false);
        download(blob, `${slug(this.organization()?.name)}-projects.${format}`);
      },
      error: (error: unknown) => {
        this.exporting.set(false);
        this.exportErrorKey.set(apiErrorKey(error));
      },
    });
  }

  protected selectImportFormat(format: TransferFormat): void {
    this.importFormat.set(format);
    this.checkFile(this.file());
  }

  protected pickFile(input: HTMLInputElement): void {
    const file = input.files?.[0] ?? null;
    this.result.set(null);
    this.importErrorKey.set(null);
    this.problems.set([]);
    this.file.set(file);
    this.checkFile(file);
  }

  protected importFile(input: HTMLInputElement): void {
    const orgId = this.orgId();
    const file = this.file();
    if (!file) {
      this.fileErrorKey.set('dataTools.import.fileRequired');
    }
    if (!orgId || !file || this.fileErrorKey() || this.importing()) {
      return;
    }
    this.importing.set(true);
    this.progress.set(0);
    this.importErrorKey.set(null);
    this.problems.set([]);
    this.result.set(null);

    this.api.import(orgId, this.importFormat(), file).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress && event.total) {
          this.progress.set(Math.round((100 * event.loaded) / event.total));
        } else if (event.type === HttpEventType.Response) {
          this.importing.set(false);
          this.result.set(event.body);
          this.file.set(null);
          input.value = '';
        }
      },
      error: (error: unknown) => {
        this.importing.set(false);
        this.importErrorKey.set(apiErrorKey(error));
        this.problems.set(errorDetails(error));
      },
    });
  }

  private checkFile(file: File | null): void {
    if (!file) {
      this.fileErrorKey.set(null);
    } else if (!file.name.toLowerCase().endsWith(`.${this.importFormat()}`)) {
      this.fileErrorKey.set('dataTools.import.wrongType');
    } else if (file.size === 0) {
      this.fileErrorKey.set('dataTools.import.empty');
    } else if (file.size > MAX_IMPORT_BYTES) {
      this.fileErrorKey.set('dataTools.import.tooBig');
    } else {
      this.fileErrorKey.set(null);
    }
  }

  private resetImport(): void {
    this.file.set(null);
    this.fileErrorKey.set(null);
    this.importErrorKey.set(null);
    this.problems.set([]);
    this.result.set(null);
  }
}

function errorDetails(error: unknown): string[] {
  if (error instanceof HttpErrorResponse) {
    const details = (error.error as { details?: unknown } | null)?.details;
    if (Array.isArray(details)) {
      return details.filter((line): line is string => typeof line === 'string');
    }
  }
  return [];
}

function slug(name: string | undefined): string {
  const cleaned = (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return cleaned || 'organization';
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Released after the click has handed the file to the browser.
  setTimeout(() => URL.revokeObjectURL(url));
}
