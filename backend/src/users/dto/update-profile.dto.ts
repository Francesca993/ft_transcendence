import { IsOptional, IsString, Length, IsIn } from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateProfileDto {
    @Transform(({ value }: { value: unknown }) =>
        typeof value === 'string' ? value.trim() : value
    )
    @IsOptional()
    @IsString()
    @Length(1, 80)
    displayName?: string;

    @IsOptional()
    @IsIn(['it', 'en', 'es'])
    preferredLanguage?: string;

}