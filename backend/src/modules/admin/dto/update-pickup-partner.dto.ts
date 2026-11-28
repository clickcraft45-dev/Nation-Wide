import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class UpdatePickupPartnerDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  /** A second number to try. Null clears it. */
  @IsOptional()
  @IsString()
  alternatePhone?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
