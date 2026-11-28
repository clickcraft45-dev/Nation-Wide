import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * The shipper's details for a warehouse drop-off, as the AWB needs them: there is no pickup
 * address to read them from, so staff take them at the counter. Email is not asked for.
 */
export class UpdateShipperDetailsDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  contactName!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(20)
  contactPhone!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  contactAltPhone?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  addressLine1!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  addressLine2?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  city!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  state!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(20)
  postalCode!: string;
}
