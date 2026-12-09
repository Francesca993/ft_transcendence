import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { type Socket, io } from 'socket.io-client';
import { NotificationsService, NOTIFICATION_CREATED } from '../src/notifications/notifications.service.js';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

describe('notifications', () => {
  let t: TestApp;
  let app: INestApplication;
  let url: string;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await startApp('notifications');
    app = t.app;
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await t?.close();
  });

  const connect = async (user: TestUser) => {
    const socket = io(url, { auth: { token: user.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('ready', () => resolve());
      socket.once('connect_error', reject);
    });
    return socket;
  };

  const inbox = async (userId: string, count: number) => {
    let rows: { event: string; userId: string }[] = [];
    await vi.waitFor(async () => {
      rows = await t.prisma.notification.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      expect(rows).toHaveLength(count);
    });
    return rows;
  };

  const task = async (owner: TestUser, orgId: string, assigneeId?: string) => {
    const projectId = (
      (await t.api().post(`/api/organizations/${orgId}/projects`).set(t.as(owner)).send({ name: 'Board' }).expect(201)).body as { id: string }
    ).id;
    const created = (
      await t.api().post(`/api/organizations/${orgId}/projects/${projectId}/tasks`).set(t.as(owner)).send({ title: 'Task', assigneeId }).expect(201)
    ).body as { id: string; version: number };
    return { projectId, ...created };
  };

  it('sends a personal notification when a friend request is created', async () => {
    const requester = await t.makeUser('friend-requester');
    const recipient = await t.makeUser('friend-recipient');
    const stranger = await t.makeUser('friend-stranger');
    const socket = await connect(recipient);
    const seen: unknown[] = [];
    socket.on(NOTIFICATION_CREATED, (notification: unknown) => seen.push(notification));

    const response = await t.api()
      .post('/api/friends/requests')
      .set(t.as(requester))
      .send({ recipientId: recipient.id })
      .expect(201);

    const { id: requestId } = response.body as { id: string };
    const expected = {
      event: 'friend.requested',
      orgId: null,
      entityId: requestId,
    };

    await vi.waitFor(() => {
      expect(seen).toEqual([expect.objectContaining(expected)]);
    });

    socket.disconnect();

    const listed = await t.api().get('/api/notifications').set(t.as(recipient)).expect(200);
    expect(listed.body.items).toEqual([
      expect.objectContaining({
        ...expected,
        actor: expect.objectContaining({ id: requester.id }),
      }),
    ]);

    const requesterInbox = await t.api().get('/api/notifications').set(t.as(requester)).expect(200);
    expect(requesterInbox.body.total).toBe(0);

    const strangerInbox = await t.api().get('/api/notifications').set(t.as(stranger)).expect(200);
    expect(strangerInbox.body.total).toBe(0);
  });

  it('notifies the original requester when a friend request is accepted', async () => {
    const requester = await t.makeUser('accept-requester');
    const recipient = await t.makeUser('accept-recipient');

    const created = await t.api()
      .post('/api/friends/requests')
      .set(t.as(requester))
      .send({ recipientId: recipient.id })
      .expect(201);

    const { id: requestId } = created.body as { id: string };
    await inbox(recipient.id, 1);

    await t.api()
      .patch(`/api/friends/requests/${requestId}/accept`)
      .set(t.as(recipient))
      .expect(200);

    await inbox(requester.id, 1);

    const requesterInbox = await t.api()
      .get('/api/notifications')
      .set(t.as(requester))
      .expect(200);

    expect(requesterInbox.body.items).toEqual([
      expect.objectContaining({
        event: 'friend.accepted',
        entityId: requestId,
        orgId: null,
        actor: expect.objectContaining({ id: recipient.id }),
      }),
    ]);

    const recipientInbox = await t.api()
      .get('/api/notifications')
      .set(t.as(recipient))
      .expect(200);

    expect(recipientInbox.body.items).toEqual([
      expect.objectContaining({
        event: 'friend.requested',
        entityId: requestId,
      }),
    ]);
  });

  it.each(['cancelled', 'rejected', 'removed'] as const)(
    'sends friend.%s only to the other person after a successful deletion',
    async (action) => {
      const requester = await t.makeUser(`${action}-requester`);
      const recipient = await t.makeUser(`${action}-recipient`);
      const stranger = await t.makeUser(`${action}-stranger`);
      const created = await t.api().post('/api/friends/requests')
        .set(t.as(requester)).send({ recipientId: recipient.id }).expect(201);
      const requestId = (created.body as { id: string }).id;
      await inbox(recipient.id, 1);
      if (action === 'removed') {
        await t.api().patch(`/api/friends/requests/${requestId}/accept`)
          .set(t.as(recipient)).expect(200);
        await inbox(requester.id, 1);
      }
      const actor = action === 'cancelled' ? requester : recipient;
      const other = action === 'cancelled' ? recipient : requester;
      const users = [other, actor, stranger];
      const connected = await Promise.all(users.map(connect));
      const seen: unknown[][] = users.map(() => []);
      connected.forEach((socket, index) => {
        socket.on(NOTIFICATION_CREATED, (notification: unknown) => seen[index].push(notification));
      });
      const rows = () => t.prisma.notification.findMany({
        where: { userId: { in: users.map((user) => user.id) } }, orderBy: { id: 'asc' },
      });
      const baseline = await rows();
      const record = vi.spyOn(app.get(NotificationsService), 'record');
      const settle = async () => {
        await Promise.all(record.mock.results.map((result) => result.value));
      };
      const path = action === 'removed'
        ? `/api/friends/${other.id}` : `/api/friends/requests/${requestId}`;
      try {
        await t.api().delete(path).set(t.as(stranger)).expect(404);
        if (action === 'removed') {
          await t.api().delete(`/api/friends/requests/${requestId}`).set(t.as(actor)).expect(404);
        } else {
          await t.api().delete(`/api/friends/${other.id}`).set(t.as(actor)).expect(404);
        }
        await settle();
        expect(await rows()).toEqual(baseline);
        expect(record).not.toHaveBeenCalled();
        expect(seen).toEqual([[], [], []]);

        await t.api().delete(path).set(t.as(actor)).expect(204);
        await settle();
        const expected = {
          event: `friend.${action}`, entityId: requestId, orgId: null,
          actor: expect.objectContaining({ id: actor.id }),
        };
        await vi.waitFor(() => {
          expect(seen).toEqual([[expect.objectContaining(expected)], [], []]);
        });
        expect(await t.prisma.friendship.findUnique({ where: { id: requestId } })).toBeNull();
        const listed = await t.api().get('/api/notifications').set(t.as(other)).expect(200);
        expect(listed.body.items).toContainEqual(expect.objectContaining(expected));
        const after = await rows();
        expect(after).toHaveLength(baseline.length + 1);
        expect(after.filter((row) => row.event === `friend.${action}`)).toEqual([
          expect.objectContaining({ userId: other.id, actorId: actor.id, entityId: requestId, orgId: null }),
        ]);
        await t.api().delete(path).set(t.as(actor)).expect(404);
        await settle();
        expect(record).toHaveBeenCalledTimes(1);
        expect(await rows()).toEqual(after);
        expect(seen).toEqual([[expect.objectContaining(expected)], [], []]);
      } finally {
        record.mockRestore();
      }
    },
  );

  it('tells the person an action concerns, keeps it, and hides it from everyone else', async () => {
    const owner = await t.makeUser('owner');
    const member = await t.makeUser('member');
    const stranger = await t.makeUser('stranger');
    const orgId = await t.makeOrg('inbox', [
      { user: owner, role: 'MODERATOR' },
      { user: member, role: 'MEMBER' },
    ]);
    const socket = await connect(member);
    const seen: { event: string; taskId: string | null }[] = [];
    socket.on(NOTIFICATION_CREATED, (payload: { event: string; taskId: string | null }) => seen.push(payload));

    const { projectId, id: taskId, version } = await task(owner, orgId, member.id);
    expect((await inbox(member.id, 2)).map((row) => row.event).sort()).toEqual(['project.created', 'task.assigned']);
    await vi.waitFor(() => {
      expect(seen).toEqual(expect.arrayContaining([expect.objectContaining({ event: 'task.assigned', entityId: taskId, projectId })]));
    });
    expect(await t.prisma.notification.count({ where: { userId: owner.id } })).toBe(0);

    await t.api().patch(`/api/organizations/${orgId}/projects/${projectId}/tasks/${taskId}`).set(t.as(owner)).send({ title: 'Renamed', version }).expect(200);
    expect((await inbox(member.id, 3)).map((row) => row.event).sort()).toEqual(['project.created', 'task.assigned', 'task.updated']);

    await t.api().post(`/api/organizations/${orgId}/projects/${projectId}/tasks/${taskId}/comments`).set(t.as(owner)).send({ text: 'Look' }).expect(201);
    expect((await inbox(member.id, 4)).map((row) => row.event)).toContain('comment.created');

    const listed = await t.api().get('/api/notifications').set(t.as(member)).expect(200);
    expect(listed.body.total).toBe(4);
    const newest = (listed.body.items as { id: string; event: string; readAt: string | null }[]).find((item) => item.event === 'comment.created');
    expect(newest).toMatchObject({ readAt: null });
    const unread = await t.api().get('/api/notifications?unread=true').set(t.as(member)).expect(200);
    expect(unread.body.total).toBe(4);

    const id = newest?.id as string;
    const read = await t.api().patch(`/api/notifications/${id}`).set(t.as(member)).send({ read: true }).expect(200);
    expect(read.body.readAt).toEqual(expect.any(String));
    expect((await t.api().get('/api/notifications?unread=true').set(t.as(member)).expect(200)).body.total).toBe(3);
    const unreadAgain = await t.api().patch(`/api/notifications/${id}`).set(t.as(member)).send({ read: false }).expect(200);
    expect(unreadAgain.body.readAt).toBeNull();

    expect((await t.api().get('/api/notifications').set(t.as(stranger)).expect(200)).body.total).toBe(0);
    expect((await t.api().patch(`/api/notifications/${id}`).set(t.as(stranger)).send({ read: true }).expect(404)).body).toMatchObject({
      code: 'NOTIFICATION_NOT_FOUND',
    });
    expect(await t.prisma.notification.findUnique({ where: { id }, select: { readAt: true } })).toMatchObject({ readAt: null });
    await t.api().get('/api/notifications').expect(401);
  });

  it('tells the previous assignee, the new one, a removed member, and whoever remains when the organization goes', async () => {
    const owner = await t.makeUser('gone-owner');
    const member = await t.makeUser('gone-member');
    const colleague = await t.makeUser('gone-colleague');
    const orgId = await t.makeOrg('gone', [
      { user: owner, role: 'MODERATOR' },
      { user: member, role: 'MEMBER' },
      { user: colleague, role: 'MEMBER' },
    ]);
    const { projectId, id: taskId, version } = await task(owner, orgId, member.id);
    await inbox(member.id, 2);

    await t.api().patch(`/api/organizations/${orgId}/projects/${projectId}/tasks/${taskId}`).set(t.as(owner)).send({ assigneeId: colleague.id, version }).expect(200);
    expect((await inbox(member.id, 3)).map((row) => row.event)).toContain('task.updated');
    expect((await inbox(colleague.id, 2)).map((row) => row.event).sort()).toEqual(['project.created', 'task.assigned']);
    expect(await t.prisma.notification.count({ where: { userId: owner.id } })).toBe(0);

    await t.api().delete(`/api/organizations/${orgId}/members/${member.id}`).set(t.as(owner)).expect(204);
    expect((await inbox(member.id, 4)).map((row) => row.event)).toContain('member.removed');

    await t.api().delete(`/api/organizations/${orgId}`).set(t.as(owner)).expect(204);
    expect((await inbox(colleague.id, 3)).map((row) => row.event)).toContain('organization.deleted');
    expect(await t.prisma.notification.count({ where: { userId: owner.id, event: 'organization.deleted' } })).toBe(0);
  });

  it('answers 404 for a notification id that is not one', async () => {
    const user = await t.makeUser('missing');

    expect((await t.api().patch(`/api/notifications/${randomUUID()}`).set(t.as(user)).send({ read: true }).expect(404)).body).toMatchObject({
      code: 'NOTIFICATION_NOT_FOUND',
    });
  });
});