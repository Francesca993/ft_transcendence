import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { type Socket, io } from 'socket.io-client';
import { BOARD_VIEWERS, type BoardReply, MAX_BOARDS_PER_SOCKET } from '../src/realtime/realtime.gateway.js';
import { MAX_CONNECTIONS_PER_USER, OFFLINE_DELAY_MS, RealtimeService } from '../src/realtime/realtime.service.js';
import { type TestApp, type TestUser, startApp } from './support/http-app.js';

describe('realtime', () => {
  let t: TestApp;
  let url: string;
  let realtime: RealtimeService;
  let jwt: JwtService;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await startApp('realtime', (builder) => builder.overrideProvider(OFFLINE_DELAY_MS).useValue(50));
    await t.app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${(t.app.getHttpServer().address() as AddressInfo).port}`;
    realtime = t.app.get(RealtimeService);
    jwt = t.app.get(JwtService, { strict: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await t?.close();
  });

  const open = (token?: unknown) => {
    const socket = io(url, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(socket);
    return socket;
  };

  const ready = (socket: Socket) =>
    new Promise<void>((resolve, reject) => {
      socket.once('ready', () => resolve());
      socket.once('connect_error', reject);
    });

  const connect = async (user: TestUser) => {
    const socket = open(user.token);
    await ready(socket);
    return socket;
  };

  const closed = (socket: Socket) =>
    new Promise<string>((resolve) => socket.once('disconnect', (reason) => resolve(reason)));

  const received = (socket: Socket, event: string) => new Promise<unknown>((resolve) => socket.once(event, resolve));

  const join = (socket: Socket, body: unknown) => socket.timeout(2_000).emitWithAck('board:join', body) as Promise<BoardReply>;

  const record = (socket: Socket) => {
    const seen: string[] = [];
    // These share the socket and arrive when a row is saved, which is not ordered with the room events
    socket.onAny((event: string) => {
      if (['notification.created', 'notification.updated', 'activity.recorded'].includes(event)) return;
      seen.push(event);
    });
    return seen;
  };

  // Everything the server sent before this marker has reached the socket once the marker has.
  const flush = async (socket: Socket, user: TestUser) => {
    const marker = received(socket, 'flushed');
    realtime.emitToUser(user.id, 'flushed', null);
    await marker;
  };

  const makeProject = async (owner: TestUser, orgId: string, name = 'Board') =>
    ((await t.api().post(`/api/organizations/${orgId}/projects`).set(t.as(owner)).send({ name }).expect(201)).body as { id: string }).id;

  const makeTask = async (owner: TestUser, orgId: string, projectId: string) =>
    ((await t.api().post(`/api/organizations/${orgId}/projects/${projectId}/tasks`).set(t.as(owner)).send({ title: 'Task' }).expect(201))
      .body as { id: string }).id;

  // Lets a read of the memberships finish, the first by default, then holds its answer until `release` is called.
  const holdMembershipRead = (method: 'findMany' | 'findFirst', readsBefore = 0) => {
    let release!: () => void;
    let reached!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const reachedRead = new Promise<void>((resolve) => (reached = resolve));
    const delegate = t.prisma.membership;
    const original = delegate[method].bind(delegate) as (args: unknown) => Promise<unknown>;
    const spy = vi.spyOn(delegate, method);
    for (let read = 0; read < readsBefore; read += 1) spy.mockImplementationOnce(original as never);
    spy.mockImplementationOnce(((args: unknown) =>
      original(args).then(async (rows) => {
        reached();
        await released;
        return rows;
      })) as never);
    return { reached: reachedRead, release };
  };

  describe('connection', () => {
    it('accepts a valid token, marks the user online and offline again when the socket closes', async () => {
      const user = await t.makeUser('online');
      const socket = await connect(user);

      expect(realtime.isOnline(user.id)).toBe(true);
      socket.disconnect();
      await vi.waitFor(() => expect(realtime.isOnline(user.id)).toBe(false));
    });

    it.each([
      ['no token', undefined],
      ['an empty token', ''],
      ['a token that is not a string', 42],
      ['a forged token', 'not.a.token'],
    ])('closes a socket opened with %s', async (_, token) => {
      const socket = open(token);
      const unauthorized = received(socket, 'unauthorized');

      expect(await closed(socket)).toBe('io server disconnect');
      await unauthorized;
    });

    it('closes a socket opened with the token of a deleted account', async () => {
      const user = await t.makeUser('deleted');
      await t.prisma.user.delete({ where: { id: user.id } });
      const socket = open(user.token);

      expect(await closed(socket)).toBe('io server disconnect');
      expect(realtime.isOnline(user.id)).toBe(false);
    });

    it('closes the socket when its token expires', async () => {
      const user = await t.makeUser('expiring');
      const socket = open(await jwt.signAsync({ sub: user.id }, { expiresIn: '2s' }));
      await ready(socket);

      expect(await closed(socket)).toBe('io server disconnect');
      await vi.waitFor(() => expect(realtime.isOnline(user.id)).toBe(false));
    }, 10_000);

    it('keeps the user online while one of two tabs is open, and announces each change once', async () => {
      const user = await t.makeUser('tabs');
      const changes: boolean[] = [];
      realtime.onPresenceChange((userId, online) => {
        if (userId === user.id) changes.push(online);
      });
      const [first, second] = await Promise.all([connect(user), connect(user)]);

      first.disconnect();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(realtime.isOnline(user.id)).toBe(true);
      second.disconnect();

      await vi.waitFor(() => expect(changes).toEqual([true, false]));
    });

    it('delivers a message to every tab of the user and to nobody else', async () => {
      const target = await t.makeUser('target');
      const other = await t.makeUser('other');
      const tabs = await Promise.all([connect(target), connect(target)]);
      const stranger = await connect(other);
      const seen = record(stranger);

      const deliveries = tabs.map((tab) => received(tab, 'friend.request'));
      realtime.emitToUser(target.id, 'friend.request', { from: other.id });

      expect(await Promise.all(deliveries)).toEqual([{ from: other.id }, { from: other.id }]);
      await flush(stranger, other);
      expect(seen).toEqual(['flushed']);
    });

    it('does not leave a user online when the tab closes while the token is being checked', async () => {
      const user = await t.makeUser('hasty');
      const changes: boolean[] = [];
      realtime.onPresenceChange((userId, online) => {
        if (userId === user.id) changes.push(online);
      });

      for (let round = 0; round < 5; round += 1) {
        const socket = open(user.token);
        socket.once('connect', () => socket.disconnect());
        await closed(socket);
      }
      await new Promise((resolve) => setTimeout(resolve, 300));

      expect(realtime.isOnline(user.id)).toBe(false);
      expect(changes.length % 2).toBe(0);
    });

    it('refuses the connections of a user beyond the limit', async () => {
      const user = await t.makeUser('crowd');
      const crowd = Array.from({ length: MAX_CONNECTIONS_PER_USER + 2 }, () => open(user.token));

      const outcomes = await Promise.all(
        crowd.map(
          (socket) =>
            new Promise<string>((resolve) => {
              socket.once('ready', () => resolve('ready'));
              socket.once('too_many_connections', () => resolve('refused'));
            }),
        ),
      );

      expect(outcomes.filter((outcome) => outcome === 'ready')).toHaveLength(MAX_CONNECTIONS_PER_USER);
      expect(outcomes.filter((outcome) => outcome === 'refused')).toHaveLength(2);
    });

    it('closes every socket of a user on request', async () => {
      const user = await t.makeUser('closing');
      const tabs = await Promise.all([connect(user), connect(user)]);

      const reasons = Promise.all(tabs.map(closed));
      realtime.disconnectUser(user.id);

      expect(await reasons).toEqual(['io server disconnect', 'io server disconnect']);
    });

    it('closes the sockets of an account deleted through the API', async () => {
      const user = await t.makeUser('erased');
      const tabs = await Promise.all([connect(user), connect(user)]);

      const reasons = Promise.all(tabs.map(closed));
      await t.api().delete('/api/users/me').set(t.as(user)).expect(204);

      expect(await reasons).toEqual(['io server disconnect', 'io server disconnect']);
      await vi.waitFor(() => expect(realtime.isOnline(user.id)).toBe(false));
    });
  });

  describe('rooms', () => {
    it('sends a board change to who opened the board, an organization change to every member, and nothing outside', async () => {
      const owner = await t.makeUser('owner');
      const viewer = await t.makeUser('viewer');
      const bystander = await t.makeUser('bystander');
      const outsider = await t.makeUser('outsider');
      const orgId = await t.makeOrg('rooms', [
        { user: owner, role: 'MODERATOR' },
        { user: viewer, role: 'GUEST' },
        { user: bystander, role: 'MEMBER' },
      ]);
      const projectId = await makeProject(owner, orgId);
      const [viewing, standing, outside] = await Promise.all([connect(viewer), connect(bystander), connect(outsider)]);
      const standingSeen = record(standing);
      const outsideSeen = record(outside);
      expect(await join(viewing, { projectId })).toEqual({ ok: true });

      const created = received(viewing, 'task.created');
      const taskResponse = await t.api()
        .post(`/api/organizations/${orgId}/projects/${projectId}/tasks`)
        .set(t.as(owner))
        .send({ title: 'Realtime task' })
        .expect(201);
      const taskId = taskResponse.body.id as string;
      expect(await created).toEqual({
        actorId: owner.id,
        orgId,
        projectId,
        entityId: taskId,
        task: taskResponse.body,
      });

      const renamed = received(standing, 'project.updated');
      await t.api().patch(`/api/organizations/${orgId}/projects/${projectId}`).set(t.as(owner)).send({ name: 'Renamed' }).expect(200);
      expect(await renamed).toEqual({ actorId: owner.id, orgId, entityId: projectId });

      await Promise.all([flush(standing, bystander), flush(outside, outsider)]);
      expect(standingSeen).toEqual(['project.updated', 'flushed']);
      expect(outsideSeen).toEqual(['flushed']);
    });

    it('stops sending a board once the client leaves it', async () => {
      const owner = await t.makeUser('leave-owner');
      const viewer = await t.makeUser('leave-viewer');
      const orgId = await t.makeOrg('leave', [
        { user: owner, role: 'MODERATOR' },
        { user: viewer, role: 'MEMBER' },
      ]);
      const projectId = await makeProject(owner, orgId);
      const socket = await connect(viewer);
      expect(await join(socket, { projectId })).toEqual({ ok: true });
      expect(await socket.emitWithAck('board:leave', { projectId })).toEqual({ ok: true });
      const seen = record(socket);

      await makeTask(owner, orgId, projectId);
      await flush(socket, viewer);

      expect(seen).toEqual(['flushed']);
    });

    it('gives the same refusal for a board of another organization and for one that does not exist', async () => {
      const owner = await t.makeUser('foreign-owner');
      const outsider = await t.makeUser('foreign-outsider');
      const orgId = await t.makeOrg('foreign', [{ user: owner, role: 'MODERATOR' }]);
      const projectId = await makeProject(owner, orgId);
      const socket = await connect(outsider);
      const seen = record(socket);

      expect(await join(socket, { projectId })).toEqual({ ok: false, code: 'PROJECT_NOT_FOUND' });
      expect(await join(socket, { projectId: randomUUID() })).toEqual({ ok: false, code: 'PROJECT_NOT_FOUND' });
      await makeTask(owner, orgId, projectId);
      await flush(socket, outsider);

      expect(seen).toEqual(['flushed']);
    });

    it.each([
      ['null', null],
      ['an array', [randomUUID()]],
      ['a number', 42],
      ['a string', 'board'],
      ['no project', {}],
      ['a project id that is not a uuid', { projectId: 'board' }],
      ['a project id that is not a string', { projectId: 42 }],
    ])('answers INVALID_PAYLOAD to a join with %s', async (_, body) => {
      const socket = await connect(await t.makeUser(`garbage-${randomUUID()}`));

      expect(await join(socket, body)).toEqual({ ok: false, code: 'INVALID_PAYLOAD' });
      expect(await socket.emitWithAck('board:leave', body)).toEqual({ ok: false, code: 'INVALID_PAYLOAD' });
    });

    it('keeps working after a join sent without waiting for the answer', async () => {
      const owner = await t.makeUser('no-ack');
      const orgId = await t.makeOrg('no-ack', [{ user: owner, role: 'MODERATOR' }]);
      const projectId = await makeProject(owner, orgId);
      const socket = await connect(owner);

      socket.emit('board:join', { projectId });
      socket.emit('board:join');

      expect(await join(socket, { projectId })).toEqual({ ok: true });
    });

    it('refuses a join sent before the socket is ready', async () => {
      const owner = await t.makeUser('early');
      const orgId = await t.makeOrg('early', [{ user: owner, role: 'MODERATOR' }]);
      const projectId = await makeProject(owner, orgId);
      const held = holdMembershipRead('findMany');
      const socket = open(owner.token);
      const isReady = ready(socket);
      await held.reached;

      expect(await join(socket, { projectId })).toEqual({ ok: false, code: 'NOT_READY' });
      held.release();
      await isReady;
      expect(await join(socket, { projectId })).toEqual({ ok: true });
    });

    it('caps the boards of a socket, and a deleted project frees its place', async () => {
      const owner = await t.makeUser('boards');
      const orgId = await t.makeOrg('boards', [{ user: owner, role: 'MODERATOR' }]);
      const [extra, ...projects] = await Promise.all(
        Array.from({ length: MAX_BOARDS_PER_SOCKET + 1 }, (_, n) => makeProject(owner, orgId, `Board ${n}`)),
      );
      const socket = await connect(owner);
      for (const projectId of projects) expect(await join(socket, { projectId })).toEqual({ ok: true });

      expect(await join(socket, { projectId: projects[0] })).toEqual({ ok: true });
      expect(await join(socket, { projectId: extra })).toEqual({ ok: false, code: 'TOO_MANY_BOARDS' });
      const deleted = received(socket, 'project.deleted');
      await t.api().delete(`/api/organizations/${orgId}/projects/${projects[0]}`).set(t.as(owner)).expect(204);
      await deleted;
      expect(await join(socket, { projectId: extra })).toEqual({ ok: true });
    });

    it('frees the boards of a deleted organization', async () => {
      const owner = await t.makeUser('gone');
      const doomed = await t.makeOrg('gone', [{ user: owner, role: 'MODERATOR' }]);
      const kept = await t.makeOrg('kept', [{ user: owner, role: 'MODERATOR' }]);
      const projects = await Promise.all(Array.from({ length: MAX_BOARDS_PER_SOCKET }, (_, n) => makeProject(owner, doomed, `Board ${n}`)));
      const other = await makeProject(owner, kept);
      const socket = await connect(owner);
      for (const projectId of projects) expect(await join(socket, { projectId })).toEqual({ ok: true });

      const deleted = received(socket, 'organization.deleted');
      await t.api().delete(`/api/organizations/${doomed}`).set(t.as(owner)).expect(204);
      await deleted;

      expect(await join(socket, { projectId: other })).toEqual({ ok: true });
    });
  });

  describe('activity', () => {
    const collect = (socket: Socket) => {
      const seen: unknown[] = [];
      socket.on('activity.recorded', (payload) => seen.push(payload));
      return seen;
    };

    it('tells every member that the statistics changed, once the row is there, and nobody outside', async () => {
      const owner = await t.makeUser('stats-owner');
      const guest = await t.makeUser('stats-guest');
      const outsider = await t.makeUser('stats-out');
      const orgId = await t.makeOrg('stats', [
        { user: owner, role: 'MODERATOR' },
        { user: guest, role: 'GUEST' },
      ]);
      const [member, other] = [await connect(guest), await connect(outsider)];
      const [recorded, outside] = [collect(member), collect(other)];
      const rows: number[] = [];
      member.on('activity.recorded', () => {
        void t.prisma.activityLog.count({ where: { orgId, entityType: 'project' } }).then((count) => rows.push(count));
      });

      await makeProject(owner, orgId);

      await vi.waitFor(() => expect(rows).toEqual([1]));
      expect(recorded).toEqual([{ orgId }]);
      await flush(other, outsider);
      expect(outside).toEqual([]);
    });

    it('stops telling a member who was removed', async () => {
      const owner = await t.makeUser('stats-boss');
      const leaver = await t.makeUser('stats-leaver');
      const orgId = await t.makeOrg('stats-leave', [
        { user: owner, role: 'MODERATOR' },
        { user: leaver, role: 'MEMBER' },
      ]);
      const [boss, gone] = [await connect(owner), await connect(leaver)];
      const [seenByBoss, seenByGone] = [collect(boss), collect(gone)];

      await t.api().delete(`/api/organizations/${orgId}/members/${leaver.id}`).set(t.as(owner)).expect(204);
      await vi.waitFor(() => expect(seenByBoss).toHaveLength(1));
      await makeProject(owner, orgId);
      await vi.waitFor(() => expect(seenByBoss).toHaveLength(2));

      await flush(gone, leaver);
      expect(seenByGone).toEqual([]);
    });
  });

  describe('membership', () => {
    it('adds a new member to the organization room before its next change', async () => {
      const owner = await t.makeUser('add-owner');
      const newcomer = await t.makeUser('add-newcomer');
      const orgId = await t.makeOrg('add', [{ user: owner, role: 'MODERATOR' }]);
      const socket = await connect(newcomer);
      const seen = record(socket);

      await t.api().post(`/api/organizations/${orgId}/members`).set(t.as(owner)).send({ userId: newcomer.id }).expect(201);
      const projectId = await makeProject(owner, orgId);
      expect(await join(socket, { projectId })).toEqual({ ok: true });

      expect(seen).toEqual(['member.added', 'project.created', BOARD_VIEWERS]);
    });

    it('tells a removed member and then sends them nothing more from the organization or its boards', async () => {
      const owner = await t.makeUser('remove-owner');
      const leaving = await t.makeUser('remove-leaving');
      const orgId = await t.makeOrg('remove', [
        { user: owner, role: 'MODERATOR' },
        { user: leaving, role: 'MEMBER' },
      ]);
      const projectId = await makeProject(owner, orgId);
      const socket = await connect(leaving);
      expect(await join(socket, { projectId })).toEqual({ ok: true });
      const seen = record(socket);

      await t.api().delete(`/api/organizations/${orgId}/members/${leaving.id}`).set(t.as(owner)).expect(204);
      await makeTask(owner, orgId, projectId);
      await makeProject(owner, orgId, 'After');
      await flush(socket, leaving);

      expect(seen).toEqual(['member.removed', 'flushed']);
      expect(await join(socket, { projectId })).toEqual({ ok: false, code: 'PROJECT_NOT_FOUND' });
    });

    it('puts the creator of an organization in its room, and tells them when it is deleted', async () => {
      const creator = await t.makeUser('creator');
      const socket = await connect(creator);
      const seen = record(socket);

      const orgId = ((await t.api().post('/api/organizations').set(t.as(creator)).send({ name: 'Fresh' }).expect(201)).body as { id: string }).id;
      try {
        await makeProject(creator, orgId);
      } finally {
        await t.api().delete(`/api/organizations/${orgId}`).set(t.as(creator)).expect(204);
      }
      await flush(socket, creator);

      expect(seen).toEqual(['organization.created', 'project.created', 'organization.deleted', 'flushed']);
    });

    it('does not keep in the organization a socket whose member is removed while it connects', async () => {
      const owner = await t.makeUser('race-owner');
      const leaving = await t.makeUser('race-leaving');
      const orgId = await t.makeOrg('race-connect', [
        { user: owner, role: 'MODERATOR' },
        { user: leaving, role: 'MEMBER' },
      ]);
      const held = holdMembershipRead('findMany');
      const socket = open(leaving.token);
      const isReady = ready(socket);
      await held.reached;

      await t.api().delete(`/api/organizations/${orgId}/members/${leaving.id}`).set(t.as(owner)).expect(204);
      held.release();
      await isReady;
      const seen = record(socket);
      await makeProject(owner, orgId);
      await flush(socket, leaving);

      expect(seen).toEqual(['flushed']);
    });

    it('keeps in the organization a socket whose user is added while its memberships are read again', async () => {
      const owner = await t.makeUser('race-added-owner');
      const newcomer = await t.makeUser('race-added-newcomer');
      const orgId = await t.makeOrg('race-added', [{ user: owner, role: 'MODERATOR' }]);
      const held = holdMembershipRead('findMany', 1);
      const socket = open(newcomer.token);
      const isReady = ready(socket);
      await held.reached;

      await t.api().post(`/api/organizations/${orgId}/members`).set(t.as(owner)).send({ userId: newcomer.id }).expect(201);
      held.release();
      await isReady;
      const created = received(socket, 'project.created');
      await makeProject(owner, orgId);

      await created;
    });

    it('does not count as online a socket that closes while its memberships are read again', async () => {
      const user = await t.makeUser('race-closing');
      const changes: boolean[] = [];
      realtime.onPresenceChange((userId, online) => {
        if (userId === user.id) changes.push(online);
      });
      const held = holdMembershipRead('findMany', 1);
      const socket = open(user.token);
      await held.reached;

      socket.disconnect();
      await vi.waitFor(() => expect(socket.connected).toBe(false));
      await new Promise((resolve) => setTimeout(resolve, 100));
      held.release();
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(realtime.isOnline(user.id)).toBe(false);
      expect(changes).toEqual([]);
    });

    it('does not keep on a board a socket whose member is removed while it joins', async () => {
      const owner = await t.makeUser('race-board-owner');
      const leaving = await t.makeUser('race-board-leaving');
      const orgId = await t.makeOrg('race-board', [
        { user: owner, role: 'MODERATOR' },
        { user: leaving, role: 'MEMBER' },
      ]);
      const projectId = await makeProject(owner, orgId);
      const socket = await connect(leaving);
      const held = holdMembershipRead('findFirst');
      const answer = join(socket, { projectId });
      await held.reached;

      await t.api().delete(`/api/organizations/${orgId}/members/${leaving.id}`).set(t.as(owner)).expect(204);
      held.release();
      expect(await answer).toEqual({ ok: false, code: 'PROJECT_NOT_FOUND' });
      const seen = record(socket);
      await makeTask(owner, orgId, projectId);
      await flush(socket, leaving);

      expect(seen).toEqual(['flushed']);
    });
  });

  describe('viewers', () => {
    const viewersOf = (socket: Socket) =>
      received(socket, BOARD_VIEWERS) as Promise<{ orgId: string; projectId: string; viewers: { id: string; displayName: string }[] }>;

    it('tells the board who is looking, once per user, and drops whoever leaves or is removed', async () => {
      const owner = await t.makeUser('viewers-owner');
      const member = await t.makeUser('viewers-member');
      const guest = await t.makeUser('viewers-guest');
      const orgId = await t.makeOrg('viewers', [
        { user: owner, role: 'MODERATOR' },
        { user: member, role: 'MEMBER' },
        { user: guest, role: 'GUEST' },
      ]);
      const projectId = await makeProject(owner, orgId);
      const watching = (...people: { id: string; displayName: string }[]) => ({ orgId, projectId, viewers: people });
      const ownerView = { id: owner.id, displayName: 'User viewers-owner' };
      const memberView = { id: member.id, displayName: 'User viewers-member' };
      const guestView = { id: guest.id, displayName: 'User viewers-guest' };
      const ownerSocket = await connect(owner);
      const ownerList = viewersOf(ownerSocket);

      expect(await join(ownerSocket, { projectId })).toEqual({ ok: true });
      expect(await ownerList).toEqual(watching(ownerView));

      const memberSocket = await connect(member);
      const guestSocket = await connect(guest);
      const withMember = viewersOf(ownerSocket);
      const memberList = viewersOf(memberSocket);
      expect(await join(memberSocket, { projectId })).toEqual({ ok: true });
      expect(await withMember).toEqual(watching(memberView, ownerView));
      expect(await memberList).toEqual(watching(memberView, ownerView));

      const withGuest = viewersOf(ownerSocket);
      expect(await join(guestSocket, { projectId })).toEqual({ ok: true });
      expect(await withGuest).toEqual(watching(guestView, memberView, ownerView));

      const secondTab = await connect(member);
      const stillOnce = viewersOf(ownerSocket);
      expect(await join(secondTab, { projectId })).toEqual({ ok: true });
      expect(await stillOnce).toEqual(watching(guestView, memberView, ownerView));

      const afterOneTab = viewersOf(ownerSocket);
      expect(await secondTab.emitWithAck('board:leave', { projectId })).toEqual({ ok: true });
      expect(await afterOneTab).toEqual(watching(guestView, memberView, ownerView));

      const before = await t.prisma.activityLog.count({ where: { orgId } });
      const afterLeave = viewersOf(ownerSocket);
      expect(await memberSocket.emitWithAck('board:leave', { projectId })).toEqual({ ok: true });
      expect(await afterLeave).toEqual(watching(guestView, ownerView));
      expect(await t.prisma.activityLog.count({ where: { orgId } })).toBe(before);

      const afterDisconnect = viewersOf(ownerSocket);
      guestSocket.disconnect();
      expect(await afterDisconnect).toEqual(watching(ownerView));

      const memberBack = await connect(member);
      const returned = viewersOf(ownerSocket);
      expect(await join(memberBack, { projectId })).toEqual({ ok: true });
      expect(await returned).toEqual(watching(memberView, ownerView));
      const afterRemoval = viewersOf(ownerSocket);
      await t.api().delete(`/api/organizations/${orgId}/members/${member.id}`).set(t.as(owner)).expect(204);
      expect(await afterRemoval).toEqual(watching(ownerView));
    });
  });
});
