import { Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export interface PlacedAttachment {
  id: string;
  orgId: string;
  projectId: string;
  taskId: string;
}

const INCOMING = '.incoming';

const codeOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined;

// Files are in ATTACHMENT_UPLOAD_DIR / organization / project / task / attachment.
// The id is the name on disk, so a stored row has no path that could point outside the volume.
// Bytes land in .incoming first and move to that path only after the row exists.
@Injectable()
export class AttachmentStorage {
  private readonly logger = new Logger(AttachmentStorage.name);

  root(): string {
    return resolve(process.env.ATTACHMENT_UPLOAD_DIR ?? './uploads/attachments');
  }

  newId(): string {
    return randomUUID();
  }

  async writeIncoming(attachmentId: string, bytes: Buffer): Promise<void> {
    const path = this.incomingPath(attachmentId);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { flag: 'wx' });
  }

  async place(orgId: string, projectId: string, taskId: string, attachmentId: string): Promise<void> {
    const path = this.filePath(orgId, projectId, taskId, attachmentId);
    await mkdir(dirname(path), { recursive: true });
    await rename(this.incomingPath(attachmentId), path);
  }

  open(orgId: string, projectId: string, taskId: string, attachmentId: string) {
    return open(this.filePath(orgId, projectId, taskId, attachmentId), 'r');
  }

  // The row was not kept. A failure here has to surface: the caller must not report success while the bytes remain.
  async removeIncoming(attachmentId: string): Promise<void> {
    try {
      await rm(this.incomingPath(attachmentId));
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return;
      throw error;
    }
  }

  async removeFile(orgId: string, projectId: string, taskId: string, attachmentId: string): Promise<void> {
    if (!(await this.discard(this.filePath(orgId, projectId, taskId, attachmentId)))) return;
    await this.prune(orgId, projectId, taskId);
  }

  async removeTask(orgId: string, projectId: string, taskId: string): Promise<void> {
    await this.discard(this.directory(orgId, projectId, taskId));
    await this.prune(orgId, projectId);
  }

  async removeProject(orgId: string, projectId: string): Promise<void> {
    await this.discard(this.directory(orgId, projectId));
    await this.prune(orgId);
  }

  async removeOrganization(orgId: string): Promise<void> {
    await this.discard(this.directory(orgId));
  }

  // Moves an incoming file onto its row, deletes an incoming file with no row, and deletes a final file whose row is gone.
  async reconcile(rows: readonly PlacedAttachment[]): Promise<void> {
    const byId = new Map(rows.map((row) => [row.id, row]));
    await this.settleIncoming(byId);
    await this.removeUnlisted(byId);
  }

  private async settleIncoming(byId: Map<string, PlacedAttachment>): Promise<void> {
    let names: string[];
    try {
      names = await readdir(join(this.root(), INCOMING));
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return;
      throw error;
    }
    for (const name of names) {
      if (!isUUID(name, '4')) continue;
      const row = byId.get(name);
      if (!row) {
        await rm(join(this.root(), INCOMING, name), { force: true });
        continue;
      }
      await this.place(row.orgId, row.projectId, row.taskId, name);
    }
  }

  private async removeUnlisted(byId: Map<string, PlacedAttachment>): Promise<void> {
    let orgs: string[];
    try {
      orgs = await readdir(this.root());
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return;
      throw error;
    }
    for (const orgId of orgs) {
      if (!isUUID(orgId, '4')) continue;
      const projects = await readdir(join(this.root(), orgId));
      for (const projectId of projects) {
        if (!isUUID(projectId, '4')) continue;
        const tasks = await readdir(join(this.root(), orgId, projectId));
        for (const taskId of tasks) {
          if (!isUUID(taskId, '4')) continue;
          const files = await readdir(join(this.root(), orgId, projectId, taskId));
          for (const file of files) {
            if (!isUUID(file, '4') || byId.has(file)) continue;
            await rm(join(this.root(), orgId, projectId, taskId, file), { force: true });
          }
          await this.prune(orgId, projectId, taskId);
        }
      }
    }
  }

  private directory(...ids: string[]): string {
    for (const id of ids) this.assertId(id);
    return join(this.root(), ...ids);
  }

  private filePath(orgId: string, projectId: string, taskId: string, attachmentId: string): string {
    return this.directory(orgId, projectId, taskId, attachmentId);
  }

  private incomingPath(attachmentId: string): string {
    this.assertId(attachmentId);
    return join(this.root(), INCOMING, attachmentId);
  }

  // The id becomes a path segment. A value that is not a UUID v4 is refused before it is joined.
  private assertId(id: string): void {
    if (!isUUID(id, '4')) throw new Error('Attachment storage ids must be UUID v4');
  }

  // The database change is already committed. A failure here must not fail the request:
  // a retry would not find the rows, and the files would stay until the next start.
  private async discard(path: string): Promise<boolean> {
    try {
      await rm(path, { recursive: true, force: true });
      return true;
    } catch (error) {
      this.logger.error(`Failed to remove ${path}`, error instanceof Error ? error.stack : undefined);
      return false;
    }
  }

  private async prune(orgId: string, projectId?: string, taskId?: string): Promise<void> {
    const chain = [this.directory(orgId)];
    if (projectId) chain.unshift(this.directory(orgId, projectId));
    if (projectId && taskId) chain.unshift(this.directory(orgId, projectId, taskId));
    for (const path of chain) {
      try {
        await rmdir(path);
      } catch (error) {
        const code = codeOf(error);
        if (code === 'ENOTEMPTY') return;
        if (code === 'ENOENT') continue;
        this.logger.error(`Failed to remove ${path}`, error instanceof Error ? error.stack : undefined);
        return;
      }
    }
  }
}
