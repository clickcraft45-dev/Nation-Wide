import { IsEmail, IsString, Matches, MinLength } from 'class-validator';

// Indian numbers (+91) are exactly ten digits after the code, which also refuses the country
// code typed twice ("+91919876543210"); every other country keeps the E.164 range.
const E164_REGEX = /^\+(?:91\d{10}|(?!91)[1-9]\d{7,14})$/;

export class RegisterDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @Matches(E164_REGEX, {
    message: 'phone must be in E.164 format, e.g. +919876543210',
  })
  phone!: string;

  @IsEmail()
  email!: string;

  // 10, not the older 8 — length is what actually raises brute-force cost (current NIST 800-63B
  // guidance favors length over arbitrary complexity rules). Login's own MinLength deliberately
  // stays at 8 so this doesn't lock out any account created under the previous policy.
  @IsString()
  @MinLength(10)
  password!: string;
}
