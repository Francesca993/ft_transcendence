import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';
import { trim } from '../../common/transforms.js';

export class ListUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ maxLength: 254, description: 'Part of the display name or of the email' })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(254)
  q?: string;
}
