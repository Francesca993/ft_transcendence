import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';

export enum TransferFormat {
  json = 'json',
  csv = 'csv',
}

export class TransferQueryDto {
  @ApiPropertyOptional({ enum: TransferFormat })
  @IsEnum(TransferFormat)
  format: TransferFormat = TransferFormat.json;
}
