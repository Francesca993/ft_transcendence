import { Body, Controller, HttpCode, HttpStatus, Post, UnauthorizedException, Get, UseGuards, Req, NotFoundException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { UsersService } from '../users/users.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import type { Request } from 'express';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { ApiBearerAuth, ApiOkResponse, ApiUnauthorizedResponse, ApiNotFoundResponse } from '@nestjs/swagger';
import { MeResponseDto } from './dto/me-response.dto.js';


export type AuthenticatedRequest = Request & {
  user?: {
    userId: string;
  };
};

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly organizations: OrganizationsService,
  ) { }

  @Post('register')
  register(@Body() input: RegisterDto) {
    return this.auth.register(input);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() input: LoginDto) {
    return this.auth.login(input);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOkResponse({
    type: MeResponseDto,
    description: 'Authenticated user profile with organizations',
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid or expired access token',
  })
  @ApiNotFoundResponse({
    description: 'User not found',
  })
  async me(@Req() request: AuthenticatedRequest) {
    const userId = request.user?.userId;
    if (!userId) {
      throw new UnauthorizedException();
    }
    const user = await this.users.findByIdForProfile(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const organizations = await this.organizations.listForUser(userId);

    return {
      ...user,
      organizations,
    };
  }
}
