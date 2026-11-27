import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type PaymentMethodCode,
  type PaymentStatusCode,
} from '@nationwide/shared-types';

/** The ways money is recorded by hand; RAZORPAY only ever comes from a gateway. */
export const MANUAL_PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER'] as const;

/** One part of a split payment. */
export class OrderPaymentSplitInput {
  @IsIn(MANUAL_PAYMENT_METHODS)
  method!: PaymentMethodCode;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(1_000_000)
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;
}

export class UpdateOrderPaymentDto {
  @IsIn(PAYMENT_STATUSES)
  paymentStatus!: PaymentStatusCode;

  @IsOptional()
  @IsIn(PAYMENT_METHODS)
  paymentMethod?: PaymentMethodCode;

  @IsOptional()
  @IsPositive()
  @Max(1_000_000)
  paidAmount?: number;

  /**
   * A payment taken more than one way (cash and UPI, say). With two or more parts the server adds
   * them up for paidAmount and takes the largest as paymentMethod.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => OrderPaymentSplitInput)
  payments?: OrderPaymentSplitInput[];

  // A discount code to apply to this payment. Validated and redeemed server-side — what the
  // admin screen showed as the discount is a preview, not an instruction.
  @IsOptional()
  @IsString()
  @MaxLength(32)
  couponCode?: string;

  // Who handed the money over — a consignee's relative, an office manager, the customer
  // themselves. Free text because that is what it is at the counter.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  paymentPayerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  paymentNote?: string;

  @IsOptional()
  @IsPositive()
  @Max(1_000_000)
  refundedAmount?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  refundNote?: string;
}
