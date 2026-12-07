import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { OFFLINE_DELAY_MS, RealtimeService } from '../src/realtime/realtime.service.js';
import { startApp, type TestApp, type TestUser } from './support/http-app.js';

const friendsPath = '/api/friends';
const requestsPath = `${friendsPath}/requests`;
const presenceEvent = 'friend.presence';

describe('friendships', () => {
  let t: TestApp;
  let url: string;
  let realtime: RealtimeService;
  const sockets: Socket[] = [];

  beforeAll(async () => {
    t = await startApp('friends', (builder) =>
      builder.overrideProvider(OFFLINE_DELAY_MS).useValue(50),
    );
    await t.app.listen(0, '127.0.0.1');
    const address = t.app.getHttpServer().address() as AddressInfo;
    url = `http://127.0.0.1:${address.port}`;
    realtime = t.app.get(RealtimeService);
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await t?.close();
  });

  const send = (requester: TestUser, recipientId: string) =>
    t.api().post(requestsPath).set(t.as(requester)).send({ recipientId });

  const accept = (user: TestUser, requestId: string) =>
    t.api().patch(`${requestsPath}/${requestId}/accept`).set(t.as(user));

  const deleteRequest = (user: TestUser, requestId: string) =>
    t.api().delete(`${requestsPath}/${requestId}`).set(t.as(user));

  const list = (user: TestUser) => t.api().get(friendsPath).set(t.as(user));

  const findInSearch = async (viewer: TestUser, target: TestUser) => {
    const { email } = await t.prisma.user.findUniqueOrThrow({
      where: { id: target.id },
      select: { email: true },
    });
    const response = await t.api().get('/api/users/search').set(t.as(viewer)).query({ q: email }).expect(200);
    expect(response.body).toEqual([expect.objectContaining({ id: target.id })]);
    return (response.body as Array<{
      id: string;
      relationshipStatus: string;
      friendRequestId: string | null;
    }>)[0];
  };

  const connect = async (user: TestUser): Promise<Socket> => {
    const socket = io(url, {
      auth: { token: user.token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    await new Promise<void>((resolve, rejectConnection) => {
      socket.once('ready', () => resolve());
      socket.once('connect_error', rejectConnection);
    });
    return socket;
  };

  // The marker arrives after earlier packets in the same socket.
  const flush = async (socket: Socket, user: TestUser) => {
    const marker = `test:friends:${randomUUID()}`;
    const received = new Promise<void>((resolve) => socket.once(marker, () => resolve()));
    realtime.emitToUser(user.id, marker, null);
    await received;
  };

  it('requires authentication and validates the recipient', async () => {
    const anna = await t.makeUser('validation-anna');
    const bea = await t.makeUser('validation-bea');

    await t.api().post(requestsPath).send({ recipientId: bea.id }).expect(401);
    await t.api().get(requestsPath + '/received').expect(401);
    await send(anna, 'not-a-uuid').expect(400);

    const self = await send(anna, anna.id).expect(400);
    expect(self.body).toMatchObject({ code: 'FRIEND_REQUEST_SELF' });

    const missing = await send(anna, randomUUID()).expect(404);
    expect(missing.body).toMatchObject({ code: 'FRIEND_REQUEST_RECIPIENT_NOT_FOUND' });
  });

  it('shows pending requests in search and lists, then accepts and removes the friendship', async () => {
    const anna = await t.makeUser('flow-anna');
    const bea = await t.makeUser('flow-bea');
    const carla = await t.makeUser('flow-carla');

    expect(await findInSearch(bea, anna)).toMatchObject({
      relationshipStatus: 'NONE',
      friendRequestId: null,
    });
    const created = await send(anna, bea.id).expect(201);
    const { id: requestId } = created.body as { id: string };
    expect(created.body).toMatchObject({ requesterId: anna.id, recipientId: bea.id, status: 'PENDING' });

    const duplicate = await send(anna, bea.id).expect(409);
    expect(duplicate.body).toMatchObject({ code: 'FRIEND_REQUEST_ALREADY_SENT' });
    const inverse = await send(bea, anna.id).expect(409);
    expect(inverse.body).toMatchObject({ code: 'FRIEND_REQUEST_RECEIVED', details: [requestId] });

    expect(await findInSearch(bea, anna)).toMatchObject({
      relationshipStatus: 'REQUEST_RECEIVED',
      friendRequestId: requestId,
    });
    expect(await findInSearch(anna, bea)).toMatchObject({
      relationshipStatus: 'REQUEST_SENT',
      friendRequestId: requestId,
    });
    expect(await findInSearch(carla, anna)).toMatchObject({
      relationshipStatus: 'NONE',
      friendRequestId: null,
    });

    const received = await t.api().get(requestsPath + '/received').set(t.as(bea)).expect(200);
    const sent = await t.api().get(requestsPath + '/sent').set(t.as(anna)).expect(200);
    expect(received.body).toEqual([expect.objectContaining({ id: requestId, user: expect.objectContaining({ id: anna.id }) })]);
    expect(sent.body).toEqual([expect.objectContaining({ id: requestId, user: expect.objectContaining({ id: bea.id }) })]);
    await t.api().get(requestsPath + '/received').set(t.as(carla)).expect(200, []);

    await accept(anna, requestId).expect(404);
    await accept(carla, requestId).expect(404);
    const accepted = await accept(bea, requestId).expect(200);
    expect(accepted.body).toMatchObject({ id: requestId, status: 'ACCEPTED' });
    await t.api().get(requestsPath + '/received').set(t.as(bea)).expect(200, []);
    await t.api().get(requestsPath + '/sent').set(t.as(anna)).expect(200, []);
    expect((await list(anna).expect(200)).body).toEqual([expect.objectContaining({ id: bea.id, online: false })]);
    expect((await list(bea).expect(200)).body).toEqual([expect.objectContaining({ id: anna.id, online: false })]);
    expect(await findInSearch(bea, anna)).toMatchObject({ relationshipStatus: 'FRIENDS', friendRequestId: null });
    const alreadyFriends = await send(anna, bea.id).expect(409);
    expect(alreadyFriends.body).toMatchObject({ code: 'ALREADY_FRIENDS' });

    await t.api().delete(`${friendsPath}/${anna.id}`).set(t.as(carla)).expect(404);
    await t.api().delete(`${friendsPath}/${anna.id}`).set(t.as(bea)).expect(204);
    await list(anna).expect(200, []);
    await list(bea).expect(200, []);
  });

  it('lets the sender cancel a pending request and permits a later request', async () => {
    const anna = await t.makeUser('cancel-anna');
    const bea = await t.makeUser('cancel-bea');
    const carla = await t.makeUser('cancel-carla');
    const initial = await send(anna, bea.id).expect(201);
    const { id: requestId } = initial.body as { id: string };

    await deleteRequest(carla, requestId).expect(404);
    await deleteRequest(anna, requestId).expect(204);
    await accept(bea, requestId).expect(404);
    await t.api().get(`${requestsPath}/sent`).set(t.as(anna)).expect(200, []);
    await t.api().get(`${requestsPath}/received`).set(t.as(bea)).expect(200, []);

    const again = await send(anna, bea.id).expect(201);
    expect(again.body.id).not.toBe(requestId);
  });

  it('lets the recipient reject a pending request and protects an accepted friendship', async () => {
    const anna = await t.makeUser('reject-anna');
    const bea = await t.makeUser('reject-bea');
    const initial = await send(anna, bea.id).expect(201);
    const { id: requestId } = initial.body as { id: string };

    await deleteRequest(bea, requestId).expect(204);
    await accept(bea, requestId).expect(404);
    await t.api().get(`${requestsPath}/received`).set(t.as(bea)).expect(200, []);

    const again = await send(anna, bea.id).expect(201);
    const { id: nextRequestId } = again.body as { id: string };
    await accept(bea, nextRequestId).expect(200);
    await deleteRequest(anna, nextRequestId).expect(404);
    await deleteRequest(bea, nextRequestId).expect(404);

    expect((await list(anna).expect(200)).body).toEqual([
      expect.objectContaining({ id: bea.id }),
    ]);
  });

  it('creates only one row for two concurrent requests in opposite directions', async () => {
    const anna = await t.makeUser('race-anna');
    const bea = await t.makeUser('race-bea');

    const responses = await Promise.all([send(anna, bea.id), send(bea, anna.id)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    const created = responses.find(({ status }) => status === 201);
    const conflict = responses.find(({ status }) => status === 409);
    expect(conflict?.body).toMatchObject({
      code: 'FRIEND_REQUEST_RECEIVED',
      details: [created?.body.id],
    });
    expect(await t.prisma.friendship.count({
      where: {
        OR: [
          { requesterId: anna.id, recipientId: bea.id },
          { requesterId: bea.id, recipientId: anna.id },
        ],
      },
    })).toBe(1);
  });

  it('shows presence and sends online and offline events only to confirmed friends', async () => {
    const anna = await t.makeUser('presence-anna');
    const bea = await t.makeUser('presence-bea');
    const carla = await t.makeUser('presence-carla');
    const pending = await send(anna, bea.id).expect(201);
    await accept(bea, (pending.body as { id: string }).id).expect(200);
    await send(anna, carla.id).expect(201);

    const carlaSocket = await connect(carla);
    const beaSocket = await connect(bea);
    const friendEvents: Array<{ userId: string; online: boolean }> = [];
    const pendingEvents: unknown[] = [];
    beaSocket.on(presenceEvent, (payload: { userId: string; online: boolean }) => friendEvents.push(payload));
    carlaSocket.on(presenceEvent, (payload: unknown) => pendingEvents.push(payload));

    const firstTab = await connect(anna);
    const secondTab = await connect(anna);
    await vi.waitFor(() => {
      expect(friendEvents).toEqual([{ userId: anna.id, online: true }]);
    }, { timeout: 2_000 });

    firstTab.disconnect();
    expect((await list(bea).expect(200)).body).toEqual([expect.objectContaining({ id: anna.id, online: true })]);
    expect((await list(carla).expect(200)).body).toEqual([]);

    secondTab.disconnect();
    await vi.waitFor(() => {
      expect(friendEvents).toEqual([
        { userId: anna.id, online: true },
        { userId: anna.id, online: false },
      ]);
    }, { timeout: 2_000 });
    expect((await list(bea).expect(200)).body).toEqual([expect.objectContaining({ id: anna.id, online: false })]);
    await flush(carlaSocket, carla);
    expect(pendingEvents).toEqual([]);
  });
});
