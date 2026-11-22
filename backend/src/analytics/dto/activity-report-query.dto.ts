import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsOptional, IsString, MaxLength } from 'class-validator';

export class ActivityReportQueryDto {
  @ApiPropertyOptional({ description: 'Start of the period (ISO 8601), included. 30 days before `to` if missing.' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @ApiPropertyOptional({
    description: 'End of the period (ISO 8601), excluded. Now if missing. The period cannot be longer than 366 days.',
  })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  @ApiPropertyOptional({ description: 'IANA time zone name, for example Europe/Rome: it decides where each day starts. UTC if missing.' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  timeZone?: string;
}
