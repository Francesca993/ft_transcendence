import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AttachmentStorage } from './attachment-storage.js';

const place = async (storage: AttachmentStorage, orgId: string, projectId: string, taskId: string, attachmentId: string, bytes: Buffer) => {
  await storage.writeIncoming(attachmentId, bytes);
  await storage.place(orgId, projectId, taskId, attachmentId);
};

describe('AttachmentStorage', () => {
  let dir: string;
  let storage: AttachmentStorage;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'attachments-'));
    vi.stubEnv('ATTACHMENT_UPLOAD_DIR', dir);
    storage = new AttachmentStorage();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses an id that is not a uuid v4 before writing', async () => {
    const bytes = Buffer.from('secret');
    await expect(storage.writeIncoming('..', bytes)).rejects.toThrow('UUID v4');
    await expect(storage.place('..', randomUUID(), randomUUID(), randomUUID())).rejects.toThrow('UUID v4');
    expect(await readdir(dir)).toEqual([]);
  });

  it('stores the bytes under the organization, project and task', async () => {
    const orgId = randomUUID();
    const projectId = randomUUID();
    const taskId = randomUUID();
    const attachmentId = randomUUID();
    const bytes = Buffer.from([0x89, 0x50]);

    await place(storage, orgId, projectId, taskId, attachmentId, bytes);

    expect(await readFile(join(dir, orgId, projectId, taskId, attachmentId))).toEqual(bytes);
    await expect(readFile(join(dir, '.incoming', attachmentId))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('removes empty directories after the last file of a task is gone', async () => {
    const orgId = randomUUID();
    const projectId = randomUUID();
    const taskId = randomUUID();
    const attachmentId = randomUUID();
    await place(storage, orgId, projectId, taskId, attachmentId, Buffer.from('file'));

    await storage.removeFile(orgId, projectId, taskId, attachmentId);

    await expect(readdir(join(dir, orgId))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('removes one task, one project or the whole organization and leaves the rest', async () => {
    const orgId = randomUUID();
    const otherOrg = randomUUID();
    const projectId = randomUUID();
    const otherProject = randomUUID();
    const taskId = randomUUID();
    const otherTask = randomUUID();
    const attachmentId = randomUUID();
    const bytes = Buffer.from('file');
    await place(storage, orgId, projectId, taskId, attachmentId, bytes);
    await place(storage, orgId, projectId, otherTask, attachmentId, bytes);
    await place(storage, orgId, otherProject, taskId, attachmentId, bytes);
    await place(storage, otherOrg, projectId, taskId, attachmentId, bytes);

    await storage.removeTask(orgId, projectId, taskId);
    await expect(readdir(join(dir, orgId, projectId, taskId))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(dir, orgId, projectId, otherTask, attachmentId))).toEqual(bytes);

    await storage.removeProject(orgId, projectId);
    await expect(readdir(join(dir, orgId, projectId))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(dir, orgId, otherProject, taskId, attachmentId))).toEqual(bytes);

    await storage.removeOrganization(orgId);
    await expect(readdir(join(dir, orgId))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(join(dir, otherOrg, projectId, taskId, attachmentId))).toEqual(bytes);
  });

  it('places an incoming file that has a row and deletes files that do not', async () => {
    const orgId = randomUUID();
    const projectId = randomUUID();
    const taskId = randomUUID();
    const kept = randomUUID();
    const dropped = randomUUID();
    const orphan = randomUUID();
    await storage.writeIncoming(kept, Buffer.from('kept'));
    await storage.writeIncoming(dropped, Buffer.from('dropped'));
    await place(storage, orgId, projectId, taskId, orphan, Buffer.from('orphan'));

    await storage.reconcile([{ id: kept, orgId, projectId, taskId }]);

    expect(await readFile(join(dir, orgId, projectId, taskId, kept))).toEqual(Buffer.from('kept'));
    await expect(readFile(join(dir, '.incoming', dropped))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(join(dir, orgId, projectId, taskId, orphan))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
