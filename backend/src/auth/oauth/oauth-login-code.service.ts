
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service.js';

type OAuthLoginTicket = {
  code: string;
  browserSecret: string;
};

@Injectable()
export class OAuthLoginCodeService {
  private readonly lifetimeMs = 60 * 1000;

  constructor(private readonly prisma: PrismaService) {}

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  async create(userId: string): Promise<OAuthLoginTicket> {
    if (!userId.trim()) {
      throw new Error('User ID is required');
    }

    const code = randomBytes(32).toString('hex');
    const browserSecret = randomBytes(32).toString('hex');

    await this.prisma.oAuthLoginCode.create({
      data: {
        codeHash: this.hash(code),
        browserHash: this.hash(browserSecret),
        userId,
        expiresAt: new Date(Date.now() + this.lifetimeMs),
      },
    });

    return { code, browserSecret };
  }

  async consume(code: string, browserSecret: string): Promise<string> {
    if (!/^[0-9a-f]{64}$/.test(code) || !/^[0-9a-f]{64}$/.test(browserSecret)) {
      throw new UnauthorizedException('Invalid OAuth login code');
    }

    const codeHash = this.hash(code);
    const browserHash = this.hash(browserSecret);

    return this.prisma.$transaction(async tx => {
      const saved = await tx.oAuthLoginCode.findUnique({
        where: { codeHash },
        select: { userId: true },
      });

      if (!saved) {
        throw new UnauthorizedException('Invalid or already used OAuth login code');
      }

      const deleted = await tx.oAuthLoginCode.deleteMany({
        where: {
          codeHash,
          browserHash,
          expiresAt: { gt: new Date() },
        },
      });

      if (deleted.count !== 1) {
        throw new UnauthorizedException('Expired or invalid OAuth login code');
      }

      return saved.userId;
    });
  }
}
