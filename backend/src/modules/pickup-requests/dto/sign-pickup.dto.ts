import { IsString, MaxLength, MinLength } from 'class-validator';

/** The text field sent with the signature PNG: who actually signed, which may not be the booker. */
export class SignPickupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  signedByName!: string;
}
