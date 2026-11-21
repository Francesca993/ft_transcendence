import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { trim } from '../../common/transforms.js';

export class CreateCommentDto {
  @Transform(trim)
  @IsString()
  @Length(1, 2000)
  text!: string;
}
