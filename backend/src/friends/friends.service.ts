import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { Prisma, type Friendship } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import type { FriendUserDto, RelationshipStatus } from './dto/friendship-response.dto.js';
import { EventBus } from '../events/event-bus.js';

const userSummary = { id: true, displayName: true, avatarUrl: true } as const;

@Injectable()
export class FriendsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly events: EventBus,
  ) { }

  onModuleInit(): void {
    this.realtime.onPresenceChange((userId, online) => this.publishPresence(userId, online));
  }

  async sendRequest(requesterId: string, recipientId: string) {
    if (requesterId === recipientId) {
      throw new BadRequestException({
        code: 'FRIEND_REQUEST_SELF',
        message: 'You cannot send a friend request to yourself',
      });
    }

    await this.requireRecipient(recipientId);

    const existing = await this.findBetween(requesterId, recipientId);
    if (existing) throw this.conflictFor(existing, requesterId);

    try {
      const request = await this.prisma.friendship.create({
        data: { requesterId, recipientId },
      });

      this.events.emit('friend.requested', {
        actorId: request.requesterId,
        recipientId: request.recipientId,
        entityId: request.id,
      });

      return request;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;

      if (error.code === 'P2003') await this.requireRecipient(recipientId);
      if (error.code !== 'P2002') throw error;

      // Another request may have won the race to insert this pair.
      const concurrent = await this.findBetween(requesterId, recipientId);
      if (concurrent) throw this.conflictFor(concurrent, requesterId);

      throw new ConflictException({
        code: 'FRIENDSHIP_CONFLICT',
        message: 'The friendship changed while sending the request',
      });
    }
  }

  async listReceived(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: { recipientId: userId, status: 'PENDING' },
      select: { id: true, createdAt: true, requester: { select: userSummary } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });

    return rows.map(({ id, createdAt, requester }) => ({ id, createdAt, user: requester }));
  }

  async listSent(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: { requesterId: userId, status: 'PENDING' },
      select: { id: true, createdAt: true, recipient: { select: userSummary } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });

    return rows.map(({ id, createdAt, recipient }) => ({ id, createdAt, user: recipient }));
  }

  async acceptRequest(userId: string, requestId: string) {
    try {
      const friendship = await this.prisma.friendship.update({
        where: { id: requestId, recipientId: userId, status: 'PENDING' },
        data: { status: 'ACCEPTED' },
      });

      this.events.emit('friend.accepted', {
        actorId: friendship.recipientId,
        recipientId: friendship.requesterId,
        entityId: friendship.id,
      });
      return friendship;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw this.missingPendingRequest();
      }
      throw error;
    }
  }

  async deletePendingRequest(userId: string, requestId: string): Promise<void> {
    try {
      const request = await this.prisma.friendship.delete({
        where: {
          id: requestId,
          status: 'PENDING',
          OR: [{ requesterId: userId }, { recipientId: userId }],
        },
      });

      this.events.emit(userId === request.requesterId ? 'friend.cancelled' : 'friend.rejected', {
        actorId: userId,
        recipientId: this.otherUserId(request, userId),
        entityId: request.id,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw this.missingPendingRequest();
      }
      throw error;
    }
  }

  async listFriends(userId: string) {
    const rows = await this.prisma.friendship.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ requesterId: userId }, { recipientId: userId }],
      },
      select: {
        requester: { select: userSummary },
        recipient: { select: userSummary },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    });

    const friends = rows.map(({ requester, recipient }) =>
      requester.id === userId ? recipient : requester,
    );
    const online = new Set(this.realtime.onlineAmong(friends.map(({ id }) => id)));

    return friends.map((friend) => ({ ...friend, online: online.has(friend.id) }));
  }

  async removeFriend(userId: string, friendId: string): Promise<void> {
    const where = { ...this.pairWhere(userId, friendId), status: 'ACCEPTED' as const };
    const existing = await this.prisma.friendship.findFirst({ where });
    const missingFriendship = () => new NotFoundException({
      code: 'FRIENDSHIP_NOT_FOUND',
      message: 'Friendship not found',
    });
    if (!existing) throw missingFriendship();
    try {
      const friendship = await this.prisma.friendship.delete({
        where: { ...where, id: existing.id },
      });

      this.events.emit('friend.removed', {
        actorId: userId,
        recipientId: this.otherUserId(friendship, userId),
        entityId: friendship.id,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw missingFriendship();
      }
      throw error;
    }
  }

  async addRelationshipStatuses(userId: string, users: FriendUserDto[]) {
    if (users.length === 0) return [];

    const ids = users.map(({ id }) => id);
    const rows = await this.prisma.friendship.findMany({
      where: {
        OR: [
          { requesterId: userId, recipientId: { in: ids } },
          { recipientId: userId, requesterId: { in: ids } },
        ],
      },
    });
    const byOtherId = new Map(rows.map((row) => [this.otherUserId(row, userId), row]));

    return users.map((user) => {
      const row = byOtherId.get(user.id);
      const relationshipStatus = this.relationshipStatus(userId, row);
      return {
        ...user,
        relationshipStatus,
        friendRequestId: row && row.status === 'PENDING' ? row.id : null,
      };
    });
  }

  private async requireRecipient(recipientId: string): Promise<void> {
    const recipient = await this.prisma.user.findUnique({
      where: { id: recipientId },
      select: { id: true },
    });

    if (!recipient) {
      throw new NotFoundException({
        code: 'FRIEND_REQUEST_RECIPIENT_NOT_FOUND',
        message: 'Recipient not found',
      });
    }
  }

  private findBetween(requesterId: string, recipientId: string) {
    return this.prisma.friendship.findFirst({
      where: this.pairWhere(requesterId, recipientId),
    });
  }

  private pairWhere(requesterId: string, recipientId: string): Prisma.FriendshipWhereInput {
    return {
      OR: [
        { requesterId, recipientId },
        { requesterId: recipientId, recipientId: requesterId },
      ],
    };
  }

  private relationshipStatus(userId: string, row?: Friendship): RelationshipStatus {
    if (!row) return 'NONE';
    if (row.status === 'ACCEPTED') return 'FRIENDS';
    return row.requesterId === userId ? 'REQUEST_SENT' : 'REQUEST_RECEIVED';
  }

  private otherUserId(row: Pick<Friendship, 'requesterId' | 'recipientId'>, userId: string): string {
    return row.requesterId === userId ? row.recipientId : row.requesterId;
  }

  private conflictFor(friendship: Friendship, requesterId: string): ConflictException {
    if (friendship.status === 'ACCEPTED') {
      return new ConflictException({ code: 'ALREADY_FRIENDS', message: 'You are already friends' });
    }
    if (friendship.requesterId === requesterId) {
      return new ConflictException({
        code: 'FRIEND_REQUEST_ALREADY_SENT',
        message: 'You have already sent a friend request to this user',
      });
    }
    return new ConflictException({
      code: 'FRIEND_REQUEST_RECEIVED',
      message: 'This user has already sent you a friend request',
      details: [friendship.id],
    });
  }

  private missingPendingRequest(): NotFoundException {
    return new NotFoundException({
      code: 'FRIEND_REQUEST_NOT_FOUND',
      message: 'Pending friend request not found',
    });
  }

  private async publishPresence(userId: string, online: boolean): Promise<void> {
    const rows = await this.prisma.friendship.findMany({
      where: {
        status: 'ACCEPTED',
        OR: [{ requesterId: userId }, { recipientId: userId }],
      },
      select: { requesterId: true, recipientId: true },
    });

    // The presence may have changed again while the database query was running.
    if (this.realtime.isOnline(userId) !== online) return;

    for (const row of rows) {
      this.realtime.emitToUser(this.otherUserId(row, userId), 'friend.presence', { userId, online });
    }
  }
}
