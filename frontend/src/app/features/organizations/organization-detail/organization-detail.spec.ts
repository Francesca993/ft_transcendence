import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Me, OrgRole } from '../../../core/api/models';
import { Session } from '../../../core/auth/session';
import { OrganizationDetail } from './organization-detail';

describe('OrganizationDetail statistics link', () => {
  async function open(role: OrgRole): Promise<HTMLAnchorElement | null> {
    await TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { it: {} },
          translocoConfig: { availableLangs: ['it'], defaultLang: 'it' },
        }),
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'organizations/:orgId', component: OrganizationDetail }]),
      ],
    }).compileComponents();
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(Session).loadUser().subscribe();
    http.expectOne('/api/users/me').flush({ id: 'u1', organizations: [] } as unknown as Me);

    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/organizations/o1', OrganizationDetail);
    http.expectOne('/api/organizations/o1').flush({ id: 'o1', name: 'Org', createdAt: '' });
    http
      .expectOne('/api/organizations/o1/members')
      .flush([{ userId: 'u1', displayName: 'A', avatarUrl: '', role, joinedAt: '' }]);
    await harness.fixture.whenStable();

    return (harness.fixture.nativeElement as HTMLElement).querySelector('a.statistics');
  }

  it('leads a member to the statistics of the organization', async () => {
    expect((await open('MEMBER'))?.getAttribute('href')).toBe('/organizations/o1/analytics');
  });

  it('is not offered to a guest', async () => {
    expect(await open('GUEST')).toBeNull();
  });
});
