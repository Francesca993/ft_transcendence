import { Injectable, Logger } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

// Files are in ATTACHMENT_UPLOAD_DIR / organization / project / task / attachment.
// The id is the name on disk, so a stored row has no path that could point outside the volume.
// Removing the organization, project or task directory after the rows are gone also removes files of a task that was created while the delete was in progress
@Injectable()
export class AttachmentStorage {
  private readonly logger = new Logger(AttachmentStorage.name);

  root(): string {
    return resolve(process.env.ATTACHMENT_UPLOAD_DIR ?? './uploads/attachments');
  }

  newId(): string {
    return randomUUID();
  }

  async save(orgId: string, projectId: string, taskId: string, attachmentId: string, bytes: Buffer): Promise<void> {
    const path = this.filePath(orgId, projectId, taskId, attachmentId);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { flag: 'wx' });
  }

  open(orgId: string, projectId: string, taskId: string, attachmentId: string) {
    return open(this.filePath(orgId, projectId, taskId, attachmentId), 'r');
  }

  async removeFile(orgId: string, projectId: string, taskId: string, attachmentId: string): Promise<void> {
    await this.discard(this.filePath(orgId, projectId, taskId, attachmentId));
  }

  async removeTask(orgId: string, projectId: string, taskId: string): Promise<void> {
    await this.discard(this.directory(orgId, projectId, taskId));
  }

  async removeProject(orgId: string, projectId: string): Promise<void> {
    await this.discard(this.directory(orgId, projectId));
  }

  async removeOrganization(orgId: string): Promise<void> {
    await this.discard(this.directory(orgId));
  }

  private directory(...ids: string[]): string {
    for (const id of ids) this.assertId(id);
    return join(this.root(), ...ids);
  }

  private filePath(orgId: string, projectId: string, taskId: string, attachmentId: string): string {
    return this.directory(orgId, projectId, taskId, attachmentId);
  }

  // the id becomes a path segment. A value that is not a UUID v4 is refused before it is joined
  private assertId(id: string): void {
    if (!isUUID(id, '4')) throw new Error('Attachment storage ids must be UUID v4');
  }

  private async discard(path: string): Promise<void> {
    try {
      await rm(path, { recursive: true, force: true });
    } catch (error) {
      this.logger.error(`Failed to remove ${path}`, error instanceof Error ? error.stack : String(error));
    }
  }
}
