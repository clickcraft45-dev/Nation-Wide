import type { CancellationReceipt } from '@prisma/client';
import type { CancellationReceiptDto } from '@nationwide/shared-types';

type Row = CancellationReceipt & {
  customer?: { name: string; phone: string } | null;
  feeInvoiceNumber?: string | null;
};

export function toCancellationReceiptDto(row: Row): CancellationReceiptDto {
  return {
    id: row.id,
    receiptNumber: row.receiptNumber,
    orderId: row.orderId,
    customerId: row.customerId,
    customer: row.customer
      ? { name: row.customer.name, phone: row.customer.phone }
      : null,
    orderReference: row.orderReference,
    destination: row.destination,
    feeInvoiceId: row.feeInvoiceId,
    feeInvoiceNumber: row.feeInvoiceNumber ?? null,
    currency: row.currency,
    paidAmount: row.paidAmount,
    cancellationFee: row.cancellationFee,
    refundDue: row.refundDue,
    balanceDue: row.balanceDue,
    cancelledAt: row.cancelledAt.toISOString(),
    cancellationReason: row.cancellationReason,
    createdAt: row.createdAt.toISOString(),
  };
}
