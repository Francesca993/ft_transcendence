
import 'reflect-metadata';

import { randomUUID } from 'node:crypto';
import {
  mkdtemp,
  writeFile,
  readFile,
  access,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('DELETE /api/users/me', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let uploadDir: string;

  const prefix = `user-delete-${randomUUID()}`;
  const orgIds: string[] = [];
  const logIds: string[] = [];

  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousUploadDir = process.env.AVATAR_UPLOAD_DIR;

  // ---------------------------------------------
  // SETUP
  // ---------------------------------------------

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;

    if (!url || !new URL(url).pathname.endsWith('_test')) {
      throw new Error(
        'TEST_DATABASE_URL must point to a dedicated _test database',
      );
    }

    process.env.DATABASE_URL = url;

    uploadDir = await mkdtemp(
      join(tmpdir(), 'users-delete-'),
    );

    process.env.AVATAR_UPLOAD_DIR = uploadDir;

    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api');

    await app.init();

    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    try {
      if (prisma) {
        // I log possono sopravvivere alla DELETE
        // con userId = null: li ripuliamo tramite ID.
        await prisma.activityLog.deleteMany({
          where: {
            id: { in: logIds },
          },
        });

        await prisma.organization.deleteMany({
          where: {
            id: { in: orgIds },
          },
        });

        await prisma.user.deleteMany({
          where: {
            email: { startsWith: prefix },
          },
        });
      }
    } finally {
      try {
        if (app) {
          await app.close();
        }
      } finally {
        if (uploadDir) {
          await rm(uploadDir, {
            recursive: true,
            force: true,
          });
        }

        if (previousDatabaseUrl === undefined) {
          delete process.env.DATABASE_URL;
        } else {
          process.env.DATABASE_URL = previousDatabaseUrl;
        }

        if (previousUploadDir === undefined) {
          delete process.env.AVATAR_UPLOAD_DIR;
        } else {
          process.env.AVATAR_UPLOAD_DIR = previousUploadDir;
        }
      }
    }
  });

  // ---------------------------------------------
  // HELPERS
  // ---------------------------------------------

  async function createUser() {
    const user = await prisma.user.create({
      data: {
        email: `${prefix}-${randomUUID()}@example.com`,
        displayName: 'Test User',
      },
    });

    const token = await jwt.signAsync({
      sub: user.id,
    });

    return { user, token };
  }

  async function createOrganization(
    moderatorId: string,
    name: string,
  ) {
    const org = await prisma.organization.create({
      data: {
        name: `${prefix}-${name}`,
        memberships: {
          create: {
            userId: moderatorId,
            role: 'MODERATOR',
          },
        },
      },
    });

    orgIds.push(org.id);

    return org;
  }

  function deleteMe(token: string) {
    return request(app.getHttpServer())
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${token}`);
  }

  // ---------------------------------------------
  // AUTHENTICATION
  // ---------------------------------------------

  it('rejects deletion without authentication', async () => {
    await request(app.getHttpServer())
      .delete('/api/users/me')
      .expect(401);
  });

  it('returns 404 when the JWT identifies a missing user', async () => {
    const token = await jwt.signAsync({
      sub: randomUUID(),
    });

    await deleteMe(token).expect(404);
  });

  // ---------------------------------------------
  // NORMAL USER DELETION
  // ---------------------------------------------

  it('deletes the user and preserves related data', async () => {
    const moderator = await createUser();
    const member = await createUser();

    const org = await createOrganization(
      moderator.user.id,
      'data-preservation',
    );

    await prisma.membership.create({
      data: {
        userId: member.user.id,
        orgId: org.id,
        role: 'MEMBER',
      },
    });

    const project = await prisma.project.create({
      data: {
        orgId: org.id,
        name: 'Test Project',
      },
    });

    const task = await prisma.task.create({
      data: {
        projectId: project.id,
        title: 'Test Task',
        position: 0,
        assigneeId: member.user.id,
      },
    });

    const log = await prisma.activityLog.create({
      data: {
        userId: member.user.id,
        orgId: org.id,
        action: 'TEST_ACTION',
        entityType: 'USER',
        entityId: member.user.id,
        details: { source: 'e2e-test' },
      },
    });

    logIds.push(log.id);

    await deleteMe(member.token).expect(204);

    // User eliminato.
    expect(
      await prisma.user.findUnique({
        where: { id: member.user.id },
      }),
    ).toBeNull();

    // Membership eliminate.
    expect(
      await prisma.membership.count({
        where: { userId: member.user.id },
      }),
    ).toBe(0);

    // Organizzazione e progetto conservati.
    expect(
      await prisma.organization.findUnique({
        where: { id: org.id },
      }),
    ).not.toBeNull();

    expect(
      await prisma.project.findUnique({
        where: { id: project.id },
      }),
    ).not.toBeNull();

    // Task conservato senza assegnatario.
    const savedTask = await prisma.task.findUnique({
      where: { id: task.id },
    });

    expect(savedTask).not.toBeNull();
    expect(savedTask?.assigneeId).toBeNull();

    // Log conservato ma scollegato dall'utente.
    const savedLog = await prisma.activityLog.findUnique({
      where: { id: log.id },
    });

    expect(savedLog).not.toBeNull();
    expect(savedLog?.userId).toBeNull();

    // L'altro moderatore rimane.
    expect(
      await prisma.membership.count({
        where: {
          orgId: org.id,
          role: 'MODERATOR',
        },
      }),
    ).toBe(1);
  });

  // ---------------------------------------------
  // LAST MODERATOR
  // ---------------------------------------------

  it('blocks deletion of the last moderator', async () => {
    const { user, token } = await createUser();

    const org = await createOrganization(
      user.id,
      'last-moderator',
    );

    const response = await deleteMe(token).expect(409);

    expect(response.body.code).toBe('LAST_MODERATOR');

    // Il rollback deve conservare l'utente.
    expect(
      await prisma.user.findUnique({
        where: { id: user.id },
      }),
    ).not.toBeNull();

    // Deve conservare anche la membership.
    expect(
      await prisma.membership.count({
        where: {
          orgId: org.id,
          userId: user.id,
          role: 'MODERATOR',
        },
      }),
    ).toBe(1);
  });

  it('allows deletion when another moderator remains', async () => {
    const first = await createUser();
    const second = await createUser();

    const org = await createOrganization(
      first.user.id,
      'shared-moderators',
    );

    await prisma.membership.create({
      data: {
        userId: second.user.id,
        orgId: org.id,
        role: 'MODERATOR',
      },
    });

    await deleteMe(first.token).expect(204);

    expect(
      await prisma.user.findUnique({
        where: { id: first.user.id },
      }),
    ).toBeNull();

    const remaining = await prisma.membership.findMany({
      where: {
        orgId: org.id,
        role: 'MODERATOR',
      },
    });

    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.userId).toBe(second.user.id);
  });

  it('rolls back deletion if even one organization needs the user', async () => {
    const target = await createUser();
    const colleague = await createUser();

    const safeOrg = await createOrganization(
      target.user.id,
      'safe-organization',
    );

    await prisma.membership.create({
      data: {
        userId: colleague.user.id,
        orgId: safeOrg.id,
        role: 'MODERATOR',
      },
    });

    const blockedOrg = await createOrganization(
      target.user.id,
      'blocked-organization',
    );

    await deleteMe(target.token).expect(409);

    // Nessuna eliminazione parziale.
    expect(
      await prisma.user.findUnique({
        where: { id: target.user.id },
      }),
    ).not.toBeNull();

    expect(
      await prisma.membership.count({
        where: { userId: target.user.id },
      }),
    ).toBe(2);

    expect(
      await prisma.membership.count({
        where: {
          orgId: blockedOrg.id,
          role: 'MODERATOR',
        },
      }),
    ).toBe(1);
  });

  // ---------------------------------------------
  // AVATAR CLEANUP
  // ---------------------------------------------

  it('removes the custom avatar after account deletion', async () => {
    const { user, token } = await createUser();

    const filename = `${randomUUID()}.png`;
    const filePath = join(uploadDir, filename);

    // Il test verifica la pulizia, non l'upload.
    await writeFile(filePath, Buffer.from('test-avatar'));

    await prisma.user.update({
      where: { id: user.id },
      data: { avatarUrl: filename },
    });

    await deleteMe(token).expect(204);

    expect(
      await prisma.user.findUnique({
        where: { id: user.id },
      }),
    ).toBeNull();

    // access() fallisce se il file non esiste.
    await expect(access(filePath)).rejects.toThrow();
  });

  it('preserves the shared default avatar', async () => {
    const { user, token } = await createUser();

    const defaultPath = new URL(
      '../assets/avatars/default.png',
      import.meta.url,
    );

    const originalBytes = await readFile(defaultPath);

    await deleteMe(token).expect(204);

    expect(
      await prisma.user.findUnique({
        where: { id: user.id },
      }),
    ).toBeNull();

    expect(await readFile(defaultPath)).toEqual(originalBytes);
  });

  // ---------------------------------------------
  // CONCURRENT DELETION
  // ---------------------------------------------

  it('never leaves an organization without moderators during concurrent deletions', async () => {
    const first = await createUser();
    const second = await createUser();

    const org = await createOrganization(
      first.user.id,
      'concurrent-deletion',
    );

    await prisma.membership.create({
      data: {
        userId: second.user.id,
        orgId: org.id,
        role: 'MODERATOR',
      },
    });

    // Entrambe le DELETE partono senza attendersi
    // a vicenda.
    const responses = await Promise.all([
      deleteMe(first.token),
      deleteMe(second.token),
    ]);

    const statuses = responses
      .map((response) => response.status)
      .sort((a, b) => a - b);

    // Una DELETE riesce; l'altra deve essere bloccata.
    expect(statuses).toEqual([204, 409]);

    // Verifichiamo lo stato REALE del database.
    const moderators = await prisma.membership.findMany({
      where: {
        orgId: org.id,
        role: 'MODERATOR',
      },
    });

    expect(moderators).toHaveLength(1);

    const survivingUser = await prisma.user.findUnique({
      where: { id: moderators[0]!.userId },
    });

    expect(survivingUser).not.toBeNull();
  });
});
