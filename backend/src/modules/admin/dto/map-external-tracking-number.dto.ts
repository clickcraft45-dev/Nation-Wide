import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class MapExternalTrackingNumberDto {
  @IsUUID()
  providerId!: string;

  // Trimmed on the way in: an AWB pasted with a trailing space would otherwise be sent to the
  // carrier's tracking API as-is, and be saved as a different number from the one booked.
  @Transform(trim)
  @IsString()
  @MinLength(1)
  externalTrackingNumber!: string;

  /** "Others" only: the carrier's name, as staff want it shown. Optional. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  otherCarrierName?: string;

  /**
   * "Others" only, and required there: the carrier's tracking page. Tracking the parcel on our
   * site redirects to it, so only http(s) links are accepted, never javascript: or data:.
   */
  @IsOptional()
  @Transform(trim)
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'Enter the full tracking link, starting with https://' },
  )
  @MaxLength(2000)
  otherCarrierTrackingUrl?: string;
}
