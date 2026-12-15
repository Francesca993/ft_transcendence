import { Injectable, Logger } from '@nestjs/common';
import { isEmail, length } from 'class-validator';
import { PasswordService } from '../auth/password.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Nobody can become an admin by registering, so the first one comes from ADMIN_EMAIL and ADMIN_PASSWORD.
// It does nothing once an admin exists: changing the two variables later does not change that account.
@Injectable()
export class AdminSeedService {
  private readonly logger = new Logger(AdminSeedService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
  ) {}

  async run(): Promise<void> {
    if (await this.prisma.user.findFirst({ where: { systemRole: 'ADMIN' }, select: { id: true } })) return;

    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password) {
      this.logger.warn('There is no admin: set ADMIN_EMAIL and ADMIN_PASSWORD to create the first one');
      return;
    }
    // Same limits as the registration form, or the login page would refuse them.
    if (!isEmail(email) || !length(password, 15, 128)) {
      throw new Error('ADMIN_EMAIL must be a valid email and ADMIN_PASSWORD must have 15 to 128 characters');
    }
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      this.logger.warn('ADMIN_EMAIL already belongs to a user: choose another one to create the first admin');
      return;
    }
    await this.prisma.user.create({
      data: { email, displayName: 'Admin', systemRole: 'ADMIN', passwordHash: await this.passwords.hash(password) },
    });
    this.logger.log('First admin created from ADMIN_EMAIL');
  }
}
