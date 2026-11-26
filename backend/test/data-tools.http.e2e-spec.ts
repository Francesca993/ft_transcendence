import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { ExportDto } from '../src/data-tools/dto/export.dto.js';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

const formats = ['json', 'csv'] as const;
type Format = (typeof formats)[number];

describe('export and import of projects with PostgreSQL', () => {
  let t: TestApp;
  let moderator: TestUser;
  let member: TestUser;
  let guest: TestUser;
  const orgIds: string[] = [];

  beforeAll(async () => {
    t = await startApp('data-tools');
    moderator = await t.makeUser('moderator');
    member = await t.makeUser('member');
    guest = await t.makeUser('guest');
  });

  afterAll(async () => {
    if (t) await t.prisma.activityLog.deleteMany({ where: { orgId: { in: orgIds } } });
    await t?.close();
  });

  const makeOrg = async (suffix: string) => {
    const orgId = await t.makeOrg(`${suffix}-${orgIds.length}`, [
      { user: moderator, role: 'MODERATOR' },
      { user: member, role: 'MEMBER' },
      { user: guest, role: 'GUEST' },
    ]);
    orgIds.push(orgId);
    return orgId;
  };

  const exportFile = (orgId: string, format: Format, actor = moderator) =>
    t.api().get(`/api/organizations/${orgId}/export?format=${format}`).set(t.as(actor));

  const exported = async (orgId: string) => (await exportFile(orgId, 'json').expect(200)).body as ExportDto;

  const importFile = (orgId: string, content: string | Buffer, format: Format = 'json', actor = moderator) =>
    t
      .api()
      .post(`/api/organizations/${orgId}/import?format=${format}`)
      .set(t.as(actor))
      .attach('file', Buffer.from(content), `projects.${format}`);

  const countProjects = (orgId: string) => t.prisma.project.count({ where: { orgId } });

  const seed = async (orgId: string) => {
    const board = await t.prisma.project.create({
      data: { orgId, name: 'Board, "main"', description: 'first line\nsecond line' },
    });
    await t.prisma.task.createMany({
      data: [
        { projectId: board.id, title: '=sum', position: 0, status: 'TODO', dueDate: new Date('2026-12-01T09:30:00.000Z') },
        { projectId: board.id, title: 'è ✓', position: 1, status: 'TODO', description: '- a list item' },
        { projectId: board.id, title: 'doing', position: 0, status: 'IN_PROGRESS', assigneeId: member.id },
        { projectId: board.id, title: 'done', position: 0, status: 'DONE', description: 'with, comma' },
      ],
    });
    await t.prisma.project.create({ data: { orgId, name: 'Empty' } });
    await t.prisma.project.create({ data: { orgId, name: 'Empty' } });
  };

  it.each(formats)('imports what it exports as %s, in the same order and with the same content', async (format) => {
    const source = await makeOrg(`source-${format}`);
    const target = await makeOrg(`target-${format}`);
    await seed(source);

    const file = await exportFile(source, format).expect(200);
    const response = await importFile(target, format === 'json' ? JSON.stringify(file.body) : file.text, format).expect(201);

    expect(response.body).toEqual({ projects: 3, tasks: 4 });
    expect(await exported(target)).toEqual(await exported(source));
    const tasks = await t.prisma.task.findMany({
      where: { project: { orgId: target } },
      orderBy: [{ status: 'asc' }, { position: 'asc' }],
    });
    expect(tasks.map(({ status, position }) => `${status}:${position}`)).toEqual(['TODO:0', 'TODO:1', 'IN_PROGRESS:0', 'DONE:0']);
  });

  it('sends a file to download, with only the fields that can be imported', async () => {
    const orgId = await makeOrg('headers');
    await seed(orgId);

    const json = await exportFile(orgId, 'json').expect(200);
    const csv = await exportFile(orgId, 'csv').expect(200);

    expect(json.headers['content-disposition']).toBe('attachment; filename="projects.json"');
    expect(json.headers['content-type']).toContain('application/json');
    expect(csv.headers['content-disposition']).toBe('attachment; filename="projects.csv"');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.split('\r\n')[0]).toBe('projectNumber,project,projectDescription,title,description,status,dueDate,assigneeId');
    const body = json.body as ExportDto;
    expect(Object.keys(body.projects[0] ?? {}).sort()).toEqual(['description', 'name', 'tasks']);
    expect(Object.keys(body.projects[0]?.tasks[0] ?? {}).sort()).toEqual(['assigneeId', 'description', 'dueDate', 'status', 'title']);
    expect(json.text).not.toContain('@example.com');
  });

  it('exports only the projects of the organization, to every role', async () => {
    const mine = await makeOrg('mine');
    const other = await makeOrg('other');
    await t.prisma.project.create({ data: { orgId: mine, name: 'Mine' } });
    await t.prisma.project.create({ data: { orgId: other, name: 'Other' } });

    for (const actor of [moderator, member, guest]) {
      const response = await exportFile(mine, 'json', actor).expect(200);
      expect((response.body as ExportDto).projects.map(({ name }) => name)).toEqual(['Mine']);
    }
  });

  it('lets members import and answers 403 INSUFFICIENT_ROLE to a guest', async () => {
    const orgId = await makeOrg('roles');
    const file = '{"projects":[{"name":"Imported"}]}';

    const refused = await importFile(orgId, file, 'json', guest).expect(403);
    expect(refused.body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
    await importFile(orgId, file, 'json', member).expect(201);
    expect(await countProjects(orgId)).toBe(1);
  });

  it('imports nothing when anything is wrong, and reports every fault with its place', async () => {
    const orgId = await makeOrg('faults');
    const stranger = await t.makeUser('faults-stranger');
    const file = JSON.stringify({
      projects: [
        { name: 'Good', tasks: [{ title: 'fine' }] },
        { name: '', tasks: [{ title: 'x', status: 'LATER' }, { title: 'y', assigneeId: stranger.id }] },
        { name: 'Dates', tasks: [{ title: 'z', dueDate: 'tomorrow' }] },
      ],
    });

    const response = await importFile(orgId, file).expect(400);

    expect(response.body.code).toBe('IMPORT_INVALID');
    expect(response.body.details).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^projects\[1\]: name /),
        expect.stringMatching(/^projects\[1\]\.tasks\[0\]: status /),
        'projects[1].tasks[1]: assigneeId is not a member of the organization',
        expect.stringMatching(/^projects\[2\]\.tasks\[0\]: dueDate /),
      ]),
    );
    expect(await countProjects(orgId)).toBe(0);
  });

  it('refuses ids, positions and organizations chosen by the file', async () => {
    const orgId = await makeOrg('forged');
    const victim = await makeOrg('forged-victim');
    const file = JSON.stringify({
      projects: [{ name: 'x', orgId: victim, tasks: [{ title: 't', id: randomUUID(), position: 9, projectId: randomUUID() }] }],
    });

    const response = await importFile(orgId, file).expect(400);

    expect(response.body.details).toEqual(
      expect.arrayContaining([
        'projects[0]: property orgId should not exist',
        'projects[0].tasks[0]: property id should not exist',
        'projects[0].tasks[0]: property position should not exist',
        'projects[0].tasks[0]: property projectId should not exist',
      ]),
    );
    expect(await countProjects(orgId)).toBe(0);
    expect(await countProjects(victim)).toBe(0);
  });

  it('answers a missing, unreadable or empty file with a stable code', async () => {
    const orgId = await makeOrg('unreadable');
    const url = `/api/organizations/${orgId}/import`;

    const missing = await t.api().post(url).set(t.as(moderator)).expect(400);
    expect(missing.body.code).toBe('IMPORT_FILE_REQUIRED');
    expect((await importFile(orgId, '{').expect(400)).body.code).toBe('IMPORT_UNREADABLE');
    expect((await importFile(orgId, 'a,"b', 'csv').expect(400)).body.code).toBe('IMPORT_UNREADABLE');
    expect((await importFile(orgId, Buffer.from([0xff, 0xfe, 0xfd])).expect(400)).body.code).toBe('IMPORT_UNREADABLE');
    expect((await importFile(orgId, '{"projects":[]}').expect(400)).body.code).toBe('IMPORT_INVALID');
    expect((await importFile(orgId, '{"projects":[{"name":"x"}]}').query({ format: 'xml' }).expect(400)).body.code).toBe('VALIDATION_ERROR');
    expect(await countProjects(orgId)).toBe(0);
  });

  it('refuses too many projects or tasks and a file over 2 MiB', async () => {
    const orgId = await makeOrg('limits');
    const tasks = Array.from({ length: 1001 }, (_, index) => ({ title: `t${index}` }));
    const manyProjects = { projects: Array.from({ length: 101 }, (_, index) => ({ name: `p${index}` })) };

    expect((await importFile(orgId, JSON.stringify(manyProjects)).expect(400)).body.code).toBe('IMPORT_TOO_LARGE');
    expect((await importFile(orgId, JSON.stringify({ projects: [{ name: 'p', tasks }] })).expect(400)).body.code).toBe('IMPORT_TOO_LARGE');
    const big = await importFile(orgId, Buffer.alloc(2 * 1024 * 1024 + 1, ' ')).expect(413);
    expect(big.body.code).toBe('PAYLOAD_TOO_LARGE');
    expect(await countProjects(orgId)).toBe(0);
  });

  it('imports a file at the limit and logs every project and task created', async () => {
    const orgId = await makeOrg('at-limit');
    const projects = Array.from({ length: 100 }, (_, project) => ({
      name: `p${project}`,
      tasks: Array.from({ length: 10 }, (_, task) => ({ title: `t${task}`, description: 'd'.repeat(1000) })),
    }));

    const response = await importFile(orgId, JSON.stringify({ projects })).expect(201);

    expect(response.body).toEqual({ projects: 100, tasks: 1000 });
    await vi.waitFor(
      async () => {
        const actions = await t.prisma.activityLog.groupBy({ by: ['entityType', 'action'], where: { orgId }, _count: true });
        expect(Object.fromEntries(actions.map((a) => [`${a.entityType}.${a.action}`, a._count]))).toEqual({
          'project.created': 100,
          'task.created': 1000,
        });
      },
      { timeout: 20_000 },
    );
    await t.api().get('/api/health').expect(200);
  }, 60_000);
});
