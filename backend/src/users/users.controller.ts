import { Controller, Query, StreamableFile, Param, Get, Post, UploadedFile, UseInterceptors, BadRequestException, Body, Patch, NotFoundException, Req, UnauthorizedException, UseGuards, Delete, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiBearerAuth, ApiNotFoundResponse, ApiOkResponse, ApiUnauthorizedResponse, } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { MeResponseDto } from './dto/me-response.dto.js';
import type { AuthenticatedRequest } from '../auth/types/authenticated-request.type.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { FriendsService } from '../friends/friends.service.js';
import { UsersService } from './users.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { FileInterceptor } from '@nestjs/platform-express';
import { AvatarService } from './avatar.service.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { SearchUsersQueryDto } from './dto/search-users-query.dto.js';
import { SearchUserResponseDto } from './dto/search-user-response.dto.js';


@Controller('users')
export class UsersController {
    constructor(
        private readonly users: UsersService,
        private readonly organizations: OrganizationsService,
        private readonly avatarService: AvatarService,
        private readonly friends: FriendsService,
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

    @Post('me/avatar')
    @UseGuards(JwtAuthGuard)
    @UseInterceptors(
        FileInterceptor('file', {
            limits: {
                fileSize: 2 * 1024 * 1024,
            },
        }),
    )

    uploadAvatar(
        @Req() request: AuthenticatedRequest,
        @UploadedFile() file: Express.Multer.File,
    ) {
        const userId = request.user?.userId;

        if (!userId) {
            throw new UnauthorizedException();
        }
        if (!file) {
            throw new BadRequestException('Avatar file is required');
        }

        return this.avatarService.saveAvatar(userId, file);
    }

    @Get(':id/avatar')
    async getAvatar(@Param('id') userId: string): Promise<StreamableFile> {
        const filename = await this.users.getAvatar(userId);

        return this.avatarService.getAvatarFile(filename);
    }

    @Delete('me')
    @UseGuards(JwtAuthGuard)
    @HttpCode(HttpStatus.NO_CONTENT)
    async deleteMe(
        @Req() request: AuthenticatedRequest): Promise<void> {
        const userId = request.user?.userId;
        if (!userId) {
            throw new UnauthorizedException();
        }
        await this.users.deleteUser(userId);
    }

    @Get('search')
    @UseGuards(JwtAuthGuard)
    @ApiBearerAuth()
    @ApiOkResponse({ type: SearchUserResponseDto, isArray: true })
    async searchUsers(
        @CurrentUser() userId: string,
        @Query() query: SearchUsersQueryDto,
    ) {
        const results = await this.users.searchUsers(userId, query.q);
        return this.friends.addRelationshipStatuses(userId, results);
    }

}