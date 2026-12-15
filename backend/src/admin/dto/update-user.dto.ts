import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length, ValidateIf } from 'class-validator';
import { trim } from '../../common/transforms.js';

export class UpdateUserDto {
  @ApiPropertyOptional({ minLength: 1, maxLength: 80 })
  @Transform(trim)
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 80)
  displayName?: string;

  @ApiPropertyOptional({ enum: ['USER', 'ADMIN'] })
  @ValidateIf((_dto, value: unknown) => value !== undefined)
  @IsIn(['USER', 'ADMIN'])
  systemRole?: 'USER' | 'ADMIN';
}
