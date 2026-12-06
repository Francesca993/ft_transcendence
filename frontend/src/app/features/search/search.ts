import { DOCUMENT } from '@angular/common';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  debounceTime,
  distinctUntilChanged,
  finalize,
  forkJoin,
  map,
  merge,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { apiErrorKey } from '../../core/api/api-error';
import { Member, Page, Project, Task, TaskStatus } from '../../core/api/models';
import { OrganizationsApi } from '../../core/api/organizations-api';
import { ProjectsApi } from '../../core/api/projects-api';
import { TASK_STATUSES } from '../../core/api/tasks-api';
import { Session } from '../../core/auth/session';
import { SearchApi } from './search-api';
import {
  DEFAULT_ORDER,
  DEFAULT_PAGE_SIZE,
  DEFAULT_SORT,
  ORDERS,
  PAGE_SIZES,
  SEARCH_Q_MAX,
  SORTS,
  SearchDraft,
  dateInputToIso,
  isoToDateInput,
  readSearch,
  sameQuery,
  toQueryParams,
} from './search-params';

@Component({
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    TranslocoPipe,
  ],
  selector: 'app-search',
  styleUrl: './search.scss',
  templateUrl: './search.html',
})
export class Search {
  private readonly api = inject(SearchApi);
  private readonly organizationsApi = inject(OrganizationsApi);
  private readonly projectsApi = inject(ProjectsApi);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly retry$ = new Subject<void>();

  protected readonly qMax = SEARCH_Q_MAX;
  protected readonly statuses = TASK_STATUSES;
  protected readonly sortChoices = [
    { value: 'createdAt:desc', key: 'createdDesc' },
    { value: 'createdAt:asc', key: 'createdAsc' },
    { value: 'dueDate:asc', key: 'dueAsc' },
    { value: 'dueDate:desc', key: 'dueDesc' },
    { value: 'title:asc', key: 'titleAsc' },
    { value: 'title:desc', key: 'titleDesc' },
  ] as const;

  protected readonly form = this.fb.group({
    org: [''],
    q: ['', [Validators.maxLength(SEARCH_Q_MAX)]],
    status: ['' as '' | TaskStatus],
    assigneeId: [''],
    projectId: [''],
    dueFrom: [''],
    dueTo: [''],
    sort: [DEFAULT_SORT as (typeof SORTS)[number]],
    order: [DEFAULT_ORDER as (typeof ORDERS)[number]],
    pageSize: [String(DEFAULT_PAGE_SIZE)],
  });

  protected readonly profileReady = signal(this.session.user() !== null);
  protected readonly organizations = computed(() => this.session.user()?.organizations ?? []);
  protected readonly orgId = signal('');
  protected readonly knownOrg = computed(() =>
    this.organizations().some((org) => org.id === this.orgId()),
  );
  protected readonly members = signal<Member[]>([]);
  protected readonly projects = signal<Project[]>([]);
  protected readonly loading = signal(false);
  protected readonly invalid = signal(false);
  protected readonly errorKey = signal<string | null>(null);
  protected readonly result = signal<Page<Task> | null>(null);

  constructor() {
    this.session.loadUser().subscribe({
      next: () => this.profileReady.set(true),
      error: () => this.profileReady.set(true),
    });

    const params$ = this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef));

    params$
      .pipe(
        map((params) => params.get('org')?.trim() ?? ''),
        distinctUntilChanged(),
        switchMap((org) => this.options(org)),
      )
      .subscribe((lists) => {
        this.members.set(lists.members);
        this.projects.set(lists.projects);
      });

    params$.pipe(switchMap((params) => this.search(params))).subscribe((page) => {
      this.result.set(page);
    });

    // Typing waits a moment. The other controls search at once. Enter in the text field does not wait.
    merge(
      this.form.controls.q.valueChanges.pipe(debounceTime(300), distinctUntilChanged()),
      this.form.controls.org.valueChanges,
      this.form.controls.status.valueChanges,
      this.form.controls.assigneeId.valueChanges,
      this.form.controls.projectId.valueChanges,
      this.form.controls.dueFrom.valueChanges,
      this.form.controls.dueTo.valueChanges,
      this.form.controls.sort.valueChanges,
      this.form.controls.order.valueChanges,
      this.form.controls.pageSize.valueChanges,
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.apply());
  }

  protected apply(page = 1): void {
    const query = this.form.controls.q;
    if (query.invalid) {
      query.markAsTouched();
      return;
    }
    let draft = this.form.getRawValue();
    // Assignee and project belong to the organization that was selected.
    if (draft.org !== this.orgId()) {
      draft = { ...draft, assigneeId: '', projectId: '' };
      this.form.patchValue({ assigneeId: '', projectId: '' }, { emitEvent: false });
    }
    const params = toQueryParams(
      draft,
      page,
      this.dueIso('dueFrom', draft.dueFrom),
      this.dueIso('dueTo', draft.dueTo),
    );
    if (sameQuery(params, this.route.snapshot.queryParamMap)) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: params,
      replaceUrl: true,
    });
  }

  protected retry(): void {
    this.retry$.next();
  }

  protected filtersActive(): boolean {
    const draft = this.form.getRawValue();
    return (
      draft.q.trim() !== '' ||
      draft.status !== '' ||
      draft.assigneeId !== '' ||
      draft.projectId !== '' ||
      draft.dueFrom !== '' ||
      draft.dueTo !== '' ||
      draft.sort !== DEFAULT_SORT ||
      draft.order !== DEFAULT_ORDER ||
      draft.pageSize !== String(DEFAULT_PAGE_SIZE)
    );
  }

  protected sortChoice(): string {
    return `${this.form.controls.sort.value}:${this.form.controls.order.value}`;
  }

  protected chooseSort(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const [sort, order] = value.split(':');
    if (
      (sort !== 'createdAt' && sort !== 'dueDate' && sort !== 'title') ||
      (order !== 'asc' && order !== 'desc')
    ) {
      return;
    }
    this.form.patchValue({ sort, order }, { emitEvent: false });
    this.apply();
  }

  protected clearFilters(): void {
    this.form.patchValue(
      {
        q: '',
        status: '',
        assigneeId: '',
        projectId: '',
        dueFrom: '',
        dueTo: '',
        sort: DEFAULT_SORT,
        order: DEFAULT_ORDER,
        pageSize: String(DEFAULT_PAGE_SIZE),
      },
      { emitEvent: false },
    );
    this.apply();
  }

  protected blurQuery(): void {
    const read = readSearch(this.route.snapshot.queryParamMap);
    const query = this.form.controls.q;
    if (read && query.value.trim() === read.draft.q) {
      query.setValue(read.draft.q, { emitEvent: false });
    }
  }

  protected pageCount(page: Page<Task>): number {
    return Math.max(1, Math.ceil(page.total / page.pageSize));
  }

  protected pageSizes(): number[] {
    const sizes: number[] = [...PAGE_SIZES];
    const current = Number(this.form.controls.pageSize.value);
    if (!sizes.includes(current) && Number.isInteger(current) && current >= 1 && current <= 100) {
      return [...sizes, current].sort((a, b) => a - b);
    }
    return sizes;
  }

  protected projectName(id: string): string | null {
    return this.projects().find((project) => project.id === id)?.name ?? null;
  }

  protected memberName(id: string | null): string | null {
    if (!id) return null;
    return this.members().find((member) => member.userId === id)?.displayName ?? null;
  }

  protected unknownAssignee(): string | null {
    const id = this.form.controls.assigneeId.value;
    if (!id || this.members().some((member) => member.userId === id)) return null;
    return id;
  }

  protected unknownProject(): string | null {
    const id = this.form.controls.projectId.value;
    if (!id || this.projects().some((project) => project.id === id)) return null;
    return id;
  }

  protected formatDue(iso: string): string {
    const lang = this.document.documentElement.lang || 'it';
    return new Intl.DateTimeFormat(lang, { dateStyle: 'medium' }).format(new Date(iso));
  }

  private options(org: string) {
    this.members.set([]);
    this.projects.set([]);
    if (!org) return EMPTY;
    return this.retry$.pipe(
      startWith(undefined),
      switchMap(() =>
        forkJoin({
          members: this.organizationsApi.members(org).pipe(catchError(() => of<Member[]>([]))),
          projects: this.projectsApi.list(org).pipe(catchError(() => of<Project[]>([]))),
        }),
      ),
    );
  }

  private search(params: ParamMap): Observable<Page<Task>> {
    const org = params.get('org')?.trim() ?? '';
    const orgChanged = org !== this.orgId();
    this.orgId.set(org);
    const read = readSearch(params);
    if (!read) {
      this.invalid.set(true);
      this.loading.set(false);
      this.result.set(null);
      this.errorKey.set(null);
      return EMPTY;
    }
    this.invalid.set(false);
    this.patchDraft(read.draft);
    if (!org) {
      this.loading.set(false);
      this.result.set(null);
      this.errorKey.set(null);
      return EMPTY;
    }
    return this.retry$.pipe(
      startWith(undefined),
      switchMap(() => {
        this.loading.set(true);
        this.errorKey.set(null);
        if (orgChanged) this.result.set(null);
        return this.api.tasks(org, read.request).pipe(
          catchError((error: unknown) => {
            this.errorKey.set(apiErrorKey(error));
            this.result.set(null);
            return EMPTY;
          }),
          finalize(() => this.loading.set(false)),
        );
      }),
    );
  }

  private patchDraft(draft: SearchDraft): void {
    const field = this.document.querySelector<HTMLInputElement>('input[name="q"]');
    const typing = field !== null && this.document.activeElement === field;
    this.form.patchValue(typing ? { ...draft, q: this.form.controls.q.value } : draft, {
      emitEvent: false,
    });
  }

  // Keep the instant from the link while the field still shows that day.
  private dueIso(name: 'dueFrom' | 'dueTo', local: string): string | undefined {
    const current = this.route.snapshot.queryParamMap.get(name);
    if (current && isoToDateInput(current) === local) return current;
    return dateInputToIso(local, name === 'dueTo');
  }
}
