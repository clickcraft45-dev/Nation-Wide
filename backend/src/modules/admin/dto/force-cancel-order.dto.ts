import {
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * An admin calling an order off after the AWB, even in transit: why, and how much of what was
 * paid goes back. The rest is kept as the cancellation charge.
 */
export class ForceCancelOrderDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  refundAmount!: number;
}
