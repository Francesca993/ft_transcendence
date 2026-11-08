import { Controller, Get, Body, Patch, NotFoundException, Req, UnauthorizedException, UseGuards, } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiUnauthorizedResponse, } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { MeResponseDto } from './dto/me-response.dto.js';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request.type.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { UsersService } from './users.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';

@Controller('users')
export class UsersController {
    constructor(
        private readonly users: UsersService,
        private readonly organizations: OrganizationsService,
    ) { }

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

    @Patch('me')
    @UseGuards(JwtAuthGuard)
    async updateProfile(
        @Req() request: AuthenticatedRequest,
        @Body() input: UpdateProfileDto,
    ) {
        const userId = request.user?.userId;

        if (!userId) {
            throw new UnauthorizedException();
        }

        return this.users.updateProfile(userId, input);
    }

}