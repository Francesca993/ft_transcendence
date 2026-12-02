import { ApiProperty } from '@nestjs/swagger';

export class SearchUserResponseDto {
    @ApiProperty()
    id!: string;

    @ApiProperty()
    displayName!: string;

    @ApiProperty()
    avatarUrl!: string;
}