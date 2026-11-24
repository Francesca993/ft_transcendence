import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

const methods = ['get', 'post', 'patch', 'delete'] as const;

interface Route {
  method: (typeof methods)[number];
  path: string;
  authenticated: boolean;
}

const contract = JSON.parse(readFileSync(new URL('../api.json', import.meta.url), 'utf8')) as {
  paths: Record<string, Record<string, { security?: unknown[] }>>;
};

const routes: Route[] = Object.entries(contract.paths).flatMap(([path, operations]) =>
  methods
    .filter((method) => operations[method])
    .map((method) => ({ method, path, authenticated: Boolean(operations[method]?.security?.length) })),
);

const organizationRoutes = routes.filter(({ path }) => path.includes('{orgId}'));
const authenticatedRoutes = routes.filter(({ authenticated }) => authenticated);

const urlOf = (path: string, orgId: string) =>
  path.replace(/\{(\w+)\}/g, (_, name: string) => (name === 'orgId' ? orgId : randomUUID()));

describe('access to the routes of the contract', () => {
  let t: TestApp;
  let stranger: TestUser;
  let orgId: string;

  const call = (route: Route, orgIdInPath = orgId) =>
    t.api()[route.method](urlOf(route.path, orgIdInPath)).send({});

  beforeAll(async () => {
    t = await startApp('isolation');
    const owner = await t.makeUser('owner');
    stranger = await t.makeUser('stranger');
    orgId = await t.makeOrg('owner', [{ user: owner, role: 'MODERATOR' }]);
    await t.makeOrg('stranger', [{ user: stranger, role: 'MODERATOR' }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('declares an access token on every route under an organization', () => {
    expect(organizationRoutes.filter(({ authenticated }) => !authenticated)).toEqual([]);
  });

  it.each(authenticatedRoutes)('$method $path needs an access token', async (route) => {
    // This callback rejects missing code/state before validating OAuth state.
    const expectedStatus = route.method === 'get' && route.path === '/api/auth/oauth/42/callback' ? 400 : 401;
    await call(route).expect(expectedStatus);
  });

  it.each(organizationRoutes)('$method $path hides the organization from a moderator of another one', async (route) => {
    const response = await call(route).set(t.as(stranger)).expect(404);

    expect(response.body).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
  });
});

describe('one person with different roles in two organizations', () => {
  let t: TestApp;
  let person: TestUser;
  let mine: { orgId: string; projectId: string };
  let theirs: { orgId: string; projectId: string };

  const makeOrgWithProject = async (suffix: string, role: 'MODERATOR' | 'GUEST') => {
    const other = await t.makeUser(`${suffix}-other`);
    const orgId = await t.makeOrg(suffix, [
      { user: person, role },
      { user: other, role: 'MODERATOR' },
    ]);
    const project = await t.prisma.project.create({ data: { orgId, name: 'Board' } });
    return { orgId, projectId: project.id };
  };

  beforeAll(async () => {
    t = await startApp('roles');
    person = await t.makeUser('person');
    mine = await makeOrgWithProject('mine', 'MODERATOR');
    theirs = await makeOrgWithProject('theirs', 'GUEST');
  });

  afterAll(async () => {
    await t?.close();
  });

  it('reports a different role for each organization', async () => {
    const response = await t.api().get('/api/users/me').set(t.as(person)).expect(200);

    const roles = Object.fromEntries(
      (response.body.organizations as { id: string; role: string }[]).map(({ id, role }) => [id, role]),
    );
    expect(roles).toEqual({ [mine.orgId]: 'MODERATOR', [theirs.orgId]: 'GUEST' });
  });

  it('applies the role of each organization to the same token', async () => {
    await t.api().post(`/api/organizations/${mine.orgId}/projects`).set(t.as(person)).send({ name: 'New' }).expect(201);
    const refused = await t
      .api()
      .post(`/api/organizations/${theirs.orgId}/projects`)
      .set(t.as(person))
      .send({ name: 'New' })
      .expect(403);
    expect(refused.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });

    await t.api().get(`/api/organizations/${theirs.orgId}/projects`).set(t.as(person)).expect(200);
    await t.api().delete(`/api/organizations/${theirs.orgId}/projects/${theirs.projectId}`).set(t.as(person)).expect(403);
    await t.api().delete(`/api/organizations/${mine.orgId}/projects/${mine.projectId}`).set(t.as(person)).expect(204);
  });

  it('does not reach a project of one organization through the path of the other', async () => {
    const response = await t
      .api()
      .get(`/api/organizations/${mine.orgId}/projects/${theirs.projectId}/tasks`)
      .set(t.as(person))
      .expect(404);

    expect(response.body).toMatchObject({ code: 'PROJECT_NOT_FOUND' });
  });
});
