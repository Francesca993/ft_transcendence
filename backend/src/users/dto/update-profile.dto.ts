import { ValidateIf, IsString, Length, IsIn } from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateProfileDto {
    @Transform(({ value }: { value: unknown }) =>
        typeof value === 'string' ? value.trim() : value
    )
    @ValidateIf((_dto, value: unknown) => value !== undefined)
    @IsString()
    @Length(1, 80)
    displayName?: string;

    @ValidateIf((_dto, value: unknown) => value !== undefined)
    @IsIn(['it', 'en', 'es'])
    preferredLanguage?: string;

}
