import { IsOptional, IsUrl, IsString, MaxLength, Length, IsEmail, IsIn } from 'class-validator';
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

    @IsOptional()
    @IsUrl({
        protocols: ['https'],
        require_protocol: true,
    })
    @MaxLength(2048)
    avatarUrl?: string;

    @Transform(({ value }: { value: unknown }) =>
        typeof value === 'string' ? value.trim().toLowerCase() : value
    )
    @IsOptional()
    @IsString()
    @IsEmail()
    email?: string;
}