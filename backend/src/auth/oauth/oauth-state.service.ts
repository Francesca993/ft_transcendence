
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { OAuthOperation, OAuthProvider } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

type OAuthStateData = {
    provider: OAuthProvider;
    operation: OAuthOperation;
    userId?: string;
};

type ConsumedOAuthState = {
    operation: OAuthOperation;
    userId: string | null;
};

@Injectable()
export class OAuthStateService {
    private readonly stateLifetimeMs = 5 * 60 * 1000;

    constructor(private readonly prisma: PrismaService) { }

    private hashState(state: string, provider: OAuthProvider): string {
        // Provider binding without schema changes; pre-deployment states must restart login.
        return createHash('sha256').update(`${provider}:${state}`).digest('hex');
    }

    async create(data: OAuthStateData): Promise<string> {
        if (data.operation === OAuthOperation.LINK && !data.userId) {
            throw new Error('User ID is required for OAuth account linking');
        }

        if (data.operation === OAuthOperation.LOGIN && data.userId) {
            throw new Error('User ID must not be provided for OAuth login');
        }

        const state = randomBytes(32).toString('hex');
        const stateHash = this.hashState(state, data.provider);
        const expiresAt = new Date(Date.now() + this.stateLifetimeMs);

        await this.prisma.oAuthState.create({
            data: {
                stateHash,
                operation: data.operation,
                userId: data.userId ?? null,
                expiresAt,
            },
        });

        return state;
    }

    async consume(state: string, provider: OAuthProvider): Promise<ConsumedOAuthState> {
        if (!/^[0-9a-f]{64}$/.test(state)) {
            throw new UnauthorizedException('Invalid OAuth state');
        }

        const stateHash = this.hashState(state, provider);

        return this.prisma.$transaction(async tx => {
            const savedState = await tx.oAuthState.findUnique({
                where: { stateHash },
                select: {
                    operation: true,
                    userId: true,
                },
            });

            if (!savedState) {
                throw new UnauthorizedException('Invalid or already used OAuth state');
            }

            const deleted = await tx.oAuthState.deleteMany({
                where: {
                    stateHash,
                    expiresAt: { gt: new Date() },
                },
            });

            if (deleted.count !== 1) {
                throw new UnauthorizedException('Expired or already used OAuth state');
            }

            return savedState;
        });
    }
}
