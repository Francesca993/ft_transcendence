import { Module } from '@nestjs/common';
import { JwtSecurityModule } from '../auth/jwt-security.module.js';
import { PasswordService } from '../auth/password.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { UsersModule } from '../users/users.module.js';
import { AdminController } from './admin.controller.js';
import { AdminSeedService } from './admin-seed.service.js';
import { AdminService } from './admin.service.js';

@Module({
  imports: [PrismaModule, JwtSecurityModule, UsersModule],
  controllers: [AdminController],
  providers: [AdminService, AdminSeedService, PasswordService],
})
export class AdminModule {}
