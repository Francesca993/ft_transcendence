import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { JwtSecurityModule } from '../auth/jwt-security.module.js';
import { FriendsModule } from '../friends/friends.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { AvatarService } from './avatar.service.js';

@Module({
  imports: [
    PrismaModule,
    OrganizationsModule,
    JwtSecurityModule,
    FriendsModule,
    RealtimeModule,
  ],
  controllers: [UsersController],
  providers: [UsersService, AvatarService],
  exports: [UsersService],
})
export class UsersModule {}