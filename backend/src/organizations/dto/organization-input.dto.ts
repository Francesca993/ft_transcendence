import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { trim } from '../../common/transforms.js';

export class OrganizationInputDto {
  @Transform(trim)
  @IsString()
  @Length(1, 80)
  name!: string;
}
