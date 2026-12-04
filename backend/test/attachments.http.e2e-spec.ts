import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import sharp from 'sharp';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import { AttachmentStorage } from '../src/files/attachment-storage.js';
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TASK } from '../src/files/attachment-types.js';
import { AttachmentsService } from '../src/files/attachments.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

let png: Buffer;
let pdf: Buffer;

describe('attachment routes with PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let uploadDir: string;
  const previousUploadDir = process.env.ATTACHMENT_UPLOAD_DIR;
  const prefix = `attachment-http-${randomUUID()}`;

  const makeUser = async (suffix: string) => {
    const user = await prisma.user.create({ data: { email: `${prefix}-${suffix}@example.com`, displayName: `User ${suffix}` } });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id }) };
  };
  type Actor = Awaited<ReturnType<typeof makeUser>>;
  const as = (actor: Actor) => ({ authorization: `Bearer ${actor.token}` });
  const api = () => request(app.getHttpServer());
  const makeTask = async (suffix: string, members: { actor: Actor; role: 'MODERATOR' | 'MEMBER' | 'GUEST' }[]) => {
    const org = await prisma.organization.create({
      data: { name: `${prefix}-${suffix}`, memberships: { create: members.map(({ actor, role }) => ({ userId: actor.id, role })) } },
    });
    const project = await prisma.project.create({ data: { orgId: org.id, name: 'Project' } });
    const task = await prisma.task.create({ data: { projectId: project.id, title: 'Task', position: 0 } });
    return {
      orgId: org.id,
      projectId: project.id,
      taskId: task.id,
      base: `/api/organizations/${org.id}/projects/${project.id}/tasks/${task.id}/attachments`,
    };
  };
  const upload = (actor: Actor, base: string, bytes: Buffer, name = 'file.bin') =>
    api().post(base).set(as(actor)).attach('file', bytes, name);
  const bytesOf = (actor: Actor, url: string) =>
    api().get(url).set(as(actor)).buffer(true);

  beforeAll(async () => {
    png = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer();
    pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
    const url = process.env.TEST_DATABASE_URL;
    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error('TEST_DATABASE_URL must point to a dedicated database whose name ends in _test');
    }
    process.env.DATABASE_URL = url;
    uploadDir = await mkdtemp(join(tmpdir(), 'attachment-http-'));
    process.env.ATTACHMENT_UPLOAD_DIR = uploadDir;
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService, { strict: false });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.organization.deleteMany({ where: { name: { startsWith: prefix } } });
        await prisma.user.deleteMany({ where: { email: { startsWith: prefix } } });
      }
    } finally {
      if (uploadDir) await rm(uploadDir, { recursive: true, force: true });
      if (previousUploadDir === undefined) delete process.env.ATTACHMENT_UPLOAD_DIR;
      else process.env.ATTACHMENT_UPLOAD_DIR = previousUploadDir;
      if (app) await app.close();
    }
  });

  it('needs a valid access token on every route', async () => {
    const base = `/api/organizations/${randomUUID()}/projects/${randomUUID()}/tasks/${randomUUID()}/attachments`;
    await api().get(base).expect(401);
    await api().post(base).attach('file', png, 'a.png').expect(401);
    await api().get(`${base}/${randomUUID()}/content`).expect(401);
    await api().delete(`${base}/${randomUUID()}`).set({ authorization: 'Bearer not-a-token' }).expect(401);
    expect(await readdir(uploadDir)).toEqual([]);
  });

  it('answers 404 ORGANIZATION_NOT_FOUND to a user who is not a member, on every route', async () => {
    const owner = await makeUser('hidden-owner');
    const stranger = await makeUser('hidden-stranger');
    const { orgId, projectId, taskId, base } = await makeTask('hidden', [{ actor: owner, role: 'MODERATOR' }]);
    const created = await upload(owner, base, png, 'secret.png').expect(201);

    const listed = await api().get(base).set(as(stranger)).expect(404);
    const posted = await upload(stranger, base, pdf, 'nope.pdf').expect(404);
    const fetched = await api().get(`${base}/${created.body.id as string}/content`).set(as(stranger)).expect(404);
    const removed = await api().delete(`${base}/${created.body.id as string}`).set(as(stranger)).expect(404);
    for (const response of [listed, posted, fetched, removed]) {
      expect(response.body).toMatchObject({ statusCode: 404, code: 'ORGANIZATION_NOT_FOUND' });
    }
    expect(await prisma.attachment.count({ where: { taskId } })).toBe(1);
    expect(await readdir(join(uploadDir, orgId, projectId, taskId))).toEqual([created.body.id]);
  });

  it('lets each role do what the permission matrix says', async () => {
    const moderator = await makeUser('roles-moderator');
    const member = await makeUser('roles-member');
    const colleague = await makeUser('roles-colleague');
    const guest = await makeUser('roles-guest');
    const { orgId, projectId, taskId, base } = await makeTask('roles', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
      { actor: colleague, role: 'MEMBER' },
      { actor: guest, role: 'GUEST' },
    ]);

    expect((await upload(guest, base, png, 'guest.png').expect(403)).body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
    const byMember = (await upload(member, base, png, 'member.png').expect(201)).body as { id: string };
    const byModerator = (await upload(moderator, base, pdf, 'moderator.pdf').expect(201)).body as { id: string };
    for (const actor of [moderator, member, colleague, guest]) {
      expect((await api().get(base).set(as(actor)).expect(200)).body).toHaveLength(2);
      await bytesOf(actor, `${base}/${byMember.id}/content`).expect(200);
    }

    expect((await api().delete(`${base}/${byMember.id}`).set(as(colleague)).expect(403)).body).toMatchObject({ code: 'INSUFFICIENT_ROLE' });
    await api().delete(`${base}/${byMember.id}`).set(as(guest)).expect(403);
    await api().delete(`${base}/${byModerator.id}`).set(as(member)).expect(403);
    expect(await prisma.attachment.count({ where: { taskId } })).toBe(2);

    await api().delete(`${base}/${byMember.id}`).set(as(member)).expect(204);
    await api().delete(`${base}/${byModerator.id}`).set(as(moderator)).expect(204);
    expect(await prisma.attachment.count({ where: { taskId } })).toBe(0);
    await expect(readdir(join(uploadDir, orgId, projectId, taskId))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('lets a moderator delete the attachment of a member and removes the file', async () => {
    const moderator = await makeUser('moderate-moderator');
    const member = await makeUser('moderate-member');
    const { orgId, projectId, taskId, base } = await makeTask('moderate', [
      { actor: moderator, role: 'MODERATOR' },
      { actor: member, role: 'MEMBER' },
    ]);
    const created = await upload(member, base, png, 'note.png').expect(201);

    await api().delete(`${base}/${created.body.id as string}`).set(as(moderator)).expect(204);

    expect(await prisma.attachment.count({ where: { taskId } })).toBe(0);
    await expect(readdir(join(uploadDir, orgId, projectId, taskId))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('returns the attachment with its uploader and the detected type, not the declared one', async () => {
    const member = await makeUser('shape');
    const { taskId, base } = await makeTask('shape', [{ actor: member, role: 'MEMBER' }]);

    const created = await upload(member, base, png, '../../etc/passwd.pdf').expect(201);

    expect(created.body).toEqual({
      id: expect.any(String),
      taskId,
      fileName: 'passwd.png',
      mimeType: 'image/png',
      size: png.length,
      createdAt: expect.any(String),
      uploader: { id: member.id, displayName: 'User shape' },
    });
    expect((await api().get(base).set(as(member)).expect(200)).body).toEqual([created.body]);
  });

  it('streams the original bytes inline, or as a download when asked', async () => {
    const member = await makeUser('stream');
    const { base } = await makeTask('stream', [{ actor: member, role: 'MEMBER' }]);
    const created = await upload(member, base, pdf, 'relazione.pdf').expect(201);
    const url = `${base}/${created.body.id as string}/content`;

    const inline = await bytesOf(member, url).expect(200);
    expect(inline.headers['content-type']).toMatch(/application\/pdf/);
    expect(inline.headers['content-disposition']).toMatch(/^inline;/);
    expect(inline.headers['x-content-type-options']).toBe('nosniff');
    expect(inline.headers['content-security-policy']).toBe('sandbox');
    expect(inline.body).toEqual(pdf);

    const download = await bytesOf(member, `${url}?download=true`).expect(200);
    expect(download.headers['content-disposition']).toMatch(/^attachment;/);
    expect(download.body).toEqual(pdf);
  });

  it('rejects a type that is not allowed and a missing file without storing anything', async () => {
    const member = await makeUser('invalid');
    const { orgId, taskId, base } = await makeTask('invalid', [{ actor: member, role: 'MEMBER' }]);

    for (const bytes of [
      Buffer.from('<svg></svg>'),
      Buffer.from('hello'),
      Buffer.from('%pdf-1.4'),
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n'),
    ]) {
      const response = await upload(member, base, bytes, 'bad.bin').expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, code: 'ATTACHMENT_TYPE_NOT_ALLOWED' });
    }
    const missing = await api().post(base).set(as(member)).field('unused', '1').expect(400);
    expect(missing.body).toMatchObject({ code: 'ATTACHMENT_REQUIRED' });
    expect(await prisma.attachment.count({ where: { taskId } })).toBe(0);
    await expect(readdir(join(uploadDir, orgId))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects a file larger than 10 MiB before storing it', async () => {
    const member = await makeUser('large');
    const { orgId, taskId, base } = await makeTask('large', [{ actor: member, role: 'MEMBER' }]);

    const response = await upload(member, base, Buffer.alloc(MAX_ATTACHMENT_BYTES + 1), 'big.pdf').expect(413);

    expect(response.body).toMatchObject({ statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });
    expect(await prisma.attachment.count({ where: { taskId } })).toBe(0);
    await expect(readdir(join(uploadDir, orgId))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('stops at 20 attachments on the same task', async () => {
    const member = await makeUser('limit');
    const { taskId, base } = await makeTask('limit', [{ actor: member, role: 'MEMBER' }]);

    for (let index = 0; index < MAX_ATTACHMENTS_PER_TASK; index += 1) {
      await upload(member, base, png, `n${index}.png`).expect(201);
    }
    const over = await upload(member, base, png, 'one-too-many.png').expect(409);

    expect(over.body).toMatchObject({ statusCode: 409, code: 'ATTACHMENT_LIMIT' });
    expect(await prisma.attachment.count({ where: { taskId } })).toBe(MAX_ATTACHMENTS_PER_TASK);
  });

  it('answers 404 TASK_NOT_FOUND and ATTACHMENT_NOT_FOUND for what does not exist in the route', async () => {
    const member = await makeUser('missing');
    const { orgId, projectId, base } = await makeTask('missing', [{ actor: member, role: 'MEMBER' }]);
    const other = await prisma.task.create({ data: { projectId, title: 'Other', position: 1 } });
    const created = await upload(member, base, png, 'a.png').expect(201);
    const ghost = `/api/organizations/${orgId}/projects/${projectId}/tasks/${randomUUID()}/attachments`;
    const elsewhere = `/api/organizations/${orgId}/projects/${projectId}/tasks/${other.id}/attachments/${created.body.id as string}/content`;

    for (const route of [
      () => api().get(ghost).set(as(member)),
      () => upload(member, ghost, png, 'a.png'),
      () => api().get(`${ghost}/${randomUUID()}/content`).set(as(member)),
      () => api().delete(`${ghost}/${randomUUID()}`).set(as(member)),
    ]) {
      expect((await route().expect(404)).body).toMatchObject({ code: 'TASK_NOT_FOUND' });
    }
    expect((await api().delete(`${base}/${randomUUID()}`).set(as(member)).expect(404)).body).toMatchObject({ code: 'ATTACHMENT_NOT_FOUND' });
    expect((await api().get(elsewhere).set(as(member)).expect(404)).body).toMatchObject({ code: 'ATTACHMENT_NOT_FOUND' });
    expect((await api().get(`${base}/${created.body.id as string}/content?download=maybe`).set(as(member)).expect(400)).body).toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('does not read a file outside the task directory when the id is not one of its attachments', async () => {
    const member = await makeUser('escape');
    const { base } = await makeTask('escape', [{ actor: member, role: 'MEMBER' }]);
    await upload(member, base, png, 'a.png').expect(201);

    const response = await api().get(`${base}/../${randomUUID()}/content`).set(as(member));

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.body).not.toEqual(png);
  });

  it('keeps the file when the uploader deletes their account and shows a null uploader', async () => {
    const reader = await makeUser('leaver-reader');
    const leaver = await makeUser('leaver');
    const { base } = await makeTask('leaver', [
      { actor: reader, role: 'MEMBER' },
      { actor: leaver, role: 'MEMBER' },
    ]);
    const created = await upload(leaver, base, png, 'last.png').expect(201);
    await api().delete('/api/users/me').set(as(leaver)).expect(204);

    const listed = await api().get(base).set(as(reader)).expect(200);
    const fetched = await bytesOf(reader, `${base}/${created.body.id as string}/content`).expect(200);

    expect(listed.body).toEqual([{ ...created.body, uploader: null }]);
    expect(fetched.body).toEqual(png);
  });

  it('finishes a file whose row exists and deletes a file whose row does not', async () => {
    const member = await makeUser('recover');
    const { orgId, projectId, taskId, base } = await makeTask('recover', [{ actor: member, role: 'MEMBER' }]);
    const created = await upload(member, base, png, 'kept.png').expect(201);
    const pending = randomUUID();
    const dropped = randomUUID();
    const ghost = randomUUID();
    await prisma.attachment.create({
      data: { id: pending, taskId, uploaderId: member.id, fileName: 'pending.png', mimeType: 'image/png', size: png.length },
    });
    const storage = app.get(AttachmentStorage);
    await storage.writeIncoming(pending, png);
    await storage.writeIncoming(dropped, Buffer.from('dropped'));
    await mkdir(join(uploadDir, orgId, projectId, taskId), { recursive: true });
    await writeFile(join(uploadDir, orgId, projectId, taskId, ghost), Buffer.from('ghost'));

    await app.get(AttachmentsService).recover();

    expect(await readFile(join(uploadDir, orgId, projectId, taskId, pending))).toEqual(png);
    expect(await readFile(join(uploadDir, orgId, projectId, taskId, created.body.id as string))).toEqual(png);
    await expect(readFile(join(uploadDir, '.incoming', dropped))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(uploadDir, orgId, projectId, taskId, ghost))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('removes the files when the task, the project or the organization is deleted', async () => {
    const moderator = await makeUser('cascade');
    const { orgId, projectId, taskId, base } = await makeTask('cascade', [{ actor: moderator, role: 'MODERATOR' }]);
    const secondProject = await prisma.project.create({ data: { orgId, name: 'Second' } });
    const secondTask = await prisma.task.create({ data: { projectId: secondProject.id, title: 'Second', position: 0 } });
    const secondBase = `/api/organizations/${orgId}/projects/${secondProject.id}/tasks/${secondTask.id}/attachments`;
    const first = await upload(moderator, base, png, 'one.png').expect(201);
    const second = await upload(moderator, secondBase, pdf, 'two.pdf').expect(201);

    await api().delete(`/api/organizations/${orgId}/projects/${projectId}/tasks/${taskId}`).set(as(moderator)).expect(204);
    await expect(readdir(join(uploadDir, orgId, projectId, taskId))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await prisma.attachment.count({ where: { id: first.body.id as string } })).toBe(0);
    expect(await readdir(join(uploadDir, orgId, secondProject.id, secondTask.id))).toEqual([second.body.id]);

    await api().delete(`/api/organizations/${orgId}/projects/${secondProject.id}`).set(as(moderator)).expect(204);
    await expect(readdir(join(uploadDir, orgId, secondProject.id))).rejects.toMatchObject({ code: 'ENOENT' });

    const thirdProject = await prisma.project.create({ data: { orgId, name: 'Third' } });
    const thirdTask = await prisma.task.create({ data: { projectId: thirdProject.id, title: 'Third', position: 0 } });
    const thirdBase = `/api/organizations/${orgId}/projects/${thirdProject.id}/tasks/${thirdTask.id}/attachments`;
    await upload(moderator, thirdBase, png, 'three.png').expect(201);
    await api().delete(`/api/organizations/${orgId}`).set(as(moderator)).expect(204);
    await expect(readdir(join(uploadDir, orgId))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
