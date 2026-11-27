import { IsUUID, Matches } from 'class-validator';

/** A customer and a window of calendar dates (YYYY-MM-DD, both inclusive, India time). */
export class InvoiceStatementQueryDto {
  @IsUUID()
  customerId!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be YYYY-MM-DD' })
  from!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be YYYY-MM-DD' })
  to!: string;
}
