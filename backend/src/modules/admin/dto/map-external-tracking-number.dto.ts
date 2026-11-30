import { Transform } from 'class-transformer';
import { IsString, IsUUID, MinLength } from 'class-validator';

export class MapExternalTrackingNumberDto {
  @IsUUID()
  providerId!: string;

  // Trimmed on the way in: an AWB pasted with a trailing space would otherwise be sent to the
  // carrier's tracking API as-is, and be saved as a different number from the one booked.
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  externalTrackingNumber!: string;
}
