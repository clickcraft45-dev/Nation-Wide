import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsPositive,
  Max,
  ValidateIf,
} from 'class-validator';

export class SetOrderDueDto {
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(1_000_000)
  dueAmount?: number;

  // A day, or null to clear it.
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsDateString()
  dueDate?: string | null;
}
