import { Type } from 'class-transformer';
import {
  INVOICE_SCHEDULE_COLUMNS,
  type InvoiceScheduleColumnKey,
} from '@nationwide/shared-types';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  type ValidationArguments,
  type ValidatorConstraintInterface,
} from 'class-validator';

/**
 * One shipment on the invoice's freight schedule. Mirrors CustomInvoiceLineDto in shared-types.
 *
 * Only `amount` is required. A row for a re-delivery fee or a correction has no AWB and no
 * weight, and a required placeholder would put invented figures on a tax document.
 */
class CustomInvoiceLineInput {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  awbNumber?: string;

  @IsOptional()
  @IsDateString()
  supplyDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  destination?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  network?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  service?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  weightKg?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  pieces?: number;

  /** Base freight. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount!: number;

  /** GMR / commercial charge. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  otherCharges?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  pss?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  fsc?: number;

  /** Amounts for the invoice's own charge columns, in the order of `extraColumns`. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsNumber({ maxDecimalPlaces: 2 }, { each: true })
  @Min(0, { each: true })
  extras?: number[];
}

class CustomBoxItemInput {
  @IsString()
  @MaxLength(200)
  description!: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  quantity!: number;

  /** Declared value of one unit, INR. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  rate!: number;
}

/** One box on the invoice: its weight and size, and what is in it. Mirrors CustomsInvoiceBoxDto. */
class CustomBoxInput {
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  weightKg!: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  dimensions?: string | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomBoxItemInput)
  items!: CustomBoxItemInput[];
}

/** Who sends the shipment. Mirrors CustomInvoiceShipmentDto.consignor. */
class ConsignorInput {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(160) legalName?: string | null;
  @IsOptional() @IsString() @MaxLength(500) address?: string | null;
  @IsOptional() @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(120) email?: string | null;
  @IsOptional() @IsString() @MaxLength(30) idLabel?: string | null;
  @IsOptional() @IsString() @MaxLength(40) idNumber?: string | null;
}

/** A document number must look like a GSTIN only when the document chosen is a GSTIN. */
@ValidatorConstraint({ name: 'gstinWhenLabelled' })
class GstinWhenLabelled implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const { idLabel } = args.object as { idLabel?: string | null };
    return (
      idLabel !== 'GSTIN' ||
      !value ||
      (typeof value === 'string' &&
        /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/i.test(value.trim()))
    );
  }

  defaultMessage(): string {
    return 'Consignee GSTIN must be 15 characters, e.g. 36ABCDE1234F1Z5';
  }
}

/** Who receives it. Mirrors CustomInvoiceShipmentDto.consignee. */
class ConsigneeInput {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional() @IsString() @MaxLength(500) address?: string | null;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  country!: string;

  @IsOptional() @IsString() @MaxLength(40) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(120) email?: string | null;
  /** Which document the number is: "GSTIN", "PAN NO.", "VAT NO."... */
  @IsOptional() @IsString() @MaxLength(30) idLabel?: string | null;

  // Free text for most documents (every country numbers its own), but a GSTIN has one shape and
  // a mistyped one on a tax invoice is worse than none.
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Validate(GstinWhenLabelled)
  idNumber?: string | null;
}

class BillingPeriodInput {
  @IsOptional() @IsDateString() from?: string | null;
  @IsOptional() @IsDateString() to?: string | null;
}

class BankInput {
  @IsOptional() @IsString() @MaxLength(80) name?: string | null;
  @IsOptional() @IsString() @MaxLength(20) ifsc?: string | null;
  @IsOptional() @IsString() @MaxLength(30) accountNo?: string | null;
}

/** The shipment a builder invoice is for. Mirrors CustomInvoiceShipmentDto. */
class CustomInvoiceShipmentInput {
  @IsOptional()
  @ValidateNested()
  @Type(() => ConsignorInput)
  consignor?: ConsignorInput | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => ConsigneeInput)
  consignee?: ConsigneeInput | null;

  @IsOptional() @IsString() @MaxLength(80) countryOfOrigin?: string | null;
  @IsOptional() @IsString() @MaxLength(40) awbNumber?: string | null;
  @IsOptional() @IsString() @MaxLength(60) carrier?: string | null;
  @IsOptional() @IsString() @MaxLength(60) service?: string | null;
  @IsOptional() @IsString() @MaxLength(120) terms?: string | null;

  @IsOptional()
  @IsIn(['STANDARD', 'FREIGHT_BILL'])
  layout?: 'STANDARD' | 'FREIGHT_BILL' | null;

  @IsOptional() @IsString() @MaxLength(20) hsnCode?: string | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => BillingPeriodInput)
  billingPeriod?: BillingPeriodInput | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => BankInput)
  bank?: BankInput | null;

  /** Labels of the extra charge columns (at most three). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  extraColumns?: string[] | null;

  /** The shipment-table columns to print; omit for all. */
  @IsOptional()
  @IsArray()
  @IsIn(INVOICE_SCHEDULE_COLUMNS.map((c) => c.key), { each: true })
  scheduleColumns?: InvoiceScheduleColumnKey[] | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  chargeableWeightKg?: number | null;
}

/** Who a builder invoice is billed to when there is no customer account. Mirrors CustomInvoiceBillToDto. */
class BillToInput {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional() @IsEmail() @MaxLength(120) email?: string | null;

  @IsOptional() @IsString() @MaxLength(160) legalName?: string | null;

  @IsOptional() @IsString() @MaxLength(500) address?: string | null;

  @IsOptional()
  @Matches(/^$|^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/i, {
    message: 'GSTIN must be 15 characters, e.g. 36ABCDE1234F1Z5',
  })
  gstin?: string | null;
}

/**
 * A one-off invoice with no order behind it.
 *
 * Two shapes, one endpoint. Either a single `grossAmount` — a re-delivery fee, packaging, a
 * correction — or `lines`, the shipment schedule the office bills from, in which case the total
 * is the sum of the rows and is NOT taken from the request: a client-supplied total that
 * disagreed with its own rows would put a figure on a tax document that nothing adds up to.
 *
 * Either way the amount is TAX-INCLUSIVE — the number the customer actually pays. It matches the
 * manual-quote path and is the figure staff have in their head; entering a pre-tax value and
 * watching the total come out higher than the amount quoted is the mistake this avoids.
 */
export class CreateCustomInvoiceDto {
  /** The customer account billed. Omit to bill `billTo` instead (the GST invoice builder). */
  @IsOptional()
  @IsString()
  customerId?: string;

  /** Typed bill-to details, used only when no `customerId` is given. */
  @IsOptional()
  @ValidateNested()
  @Type(() => BillToInput)
  billTo?: BillToInput;

  /** Consignor, consignee and shipment details, printed beside the parties. */
  @IsOptional()
  @ValidateNested()
  @Type(() => CustomInvoiceShipmentInput)
  shipment?: CustomInvoiceShipmentInput;

  /** Required only when no `lines` are given; ignored when they are. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  grossAmount?: number;

  /**
   * Printed as the invoice's line item, so it has to actually describe the supply. Optional when
   * `lines` are given, because there the schedule itself is the description.
   */
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  description?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomInvoiceLineInput)
  lines?: CustomInvoiceLineInput[];

  /**
   * The boxes being shipped and what is in each, printed as the invoice's contents list. The
   * declared values are for reference: they do not change the amount billed.
   */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomBoxInput)
  boxes?: CustomBoxInput[];

  /**
   * The date printed on the invoice, YYYY-MM-DD. Omit for today. Cannot be in the future, and
   * the number still comes from the running series.
   */
  @IsOptional()
  @IsDateString()
  invoiceDate?: string;

  /**
   * Omit for an intra-state supply. Naming a state here is what makes the invoice charge IGST
   * instead of CGST+SGST, so it is the admin's explicit call rather than an inference from a
   * free-text customer address.
   */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  placeOfSupplyState?: string;
}
