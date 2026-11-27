import { IsString, MaxLength, MinLength } from 'class-validator';

/** The account's name (or email), typed by the admin to confirm a force delete. */
export class ForceDeleteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  confirm!: string;
}
