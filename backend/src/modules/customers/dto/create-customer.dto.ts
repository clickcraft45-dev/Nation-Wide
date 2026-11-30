import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';

// E.164: '+' followed by 8-15 digits, first digit non-zero.
// Indian numbers (+91) are exactly ten digits after the code, which also refuses the country
// code typed twice ("+91919876543210"); every other country keeps the E.164 range.
const E164_REGEX = /^\+(?:91\d{10}|(?!91)[1-9]\d{7,14})$/;

export class CreateCustomerDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @Matches(E164_REGEX, {
    message: 'phone must be in E.164 format, e.g. +919876543210',
  })
  phone!: string;

  /** A second number to try. Null clears it. */
  @IsOptional()
  @Matches(E164_REGEX, {
    message: 'alternatePhone must be in E.164 format, e.g. +919876543210',
  })
  alternatePhone?: string | null;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsString()
  @MinLength(1)
  consentSource!: string;
}
