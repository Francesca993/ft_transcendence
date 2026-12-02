import { Transform } from 'class-transformer';
import { IsDefined, IsString, Length } from 'class-validator';

export class SearchUsersQueryDto {
    @Transform(({ value }) => {
        if (typeof value === 'string') {
            return value.trim();
        }

        return value;
    })
    @IsDefined()
    @IsString()
    @Length(2, 254)
    q!: string;
}

