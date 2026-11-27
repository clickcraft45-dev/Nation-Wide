-- Door surcharge (an amount the pickup partner adds at the door), the boxes on a custom invoice,
-- and the cancellation receipt issued when an order is called off.
-- AlterTable
ALTER TABLE "pickup_requests" ADD COLUMN     "door_surcharge_amount" DOUBLE PRECISION,
ADD COLUMN     "door_surcharge_approved_by_admin_id" TEXT,
ADD COLUMN     "door_surcharge_at" TIMESTAMP(3),
ADD COLUMN     "door_surcharge_reason" TEXT;

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "custom_boxes" JSONB;

-- CreateTable
CREATE TABLE "cancellation_receipts" (
    "id" TEXT NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "sequence_number" INTEGER NOT NULL,
    "financial_year" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "fee_invoice_id" TEXT,
    "supplier_name" TEXT NOT NULL,
    "supplier_gstin" TEXT,
    "supplier_address" TEXT NOT NULL,
    "recipient_name" TEXT NOT NULL,
    "recipient_phone" TEXT NOT NULL,
    "order_reference" TEXT NOT NULL,
    "destination" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "paid_amount" DOUBLE PRECISION NOT NULL,
    "cancellation_fee" DOUBLE PRECISION NOT NULL,
    "refund_due" DOUBLE PRECISION NOT NULL,
    "balance_due" DOUBLE PRECISION NOT NULL,
    "cancelled_at" TIMESTAMP(3) NOT NULL,
    "cancellation_reason" TEXT,
    "pdf_path" TEXT,
    "issued_by_admin_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cancellation_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cancellation_receipts_receipt_number_key" ON "cancellation_receipts"("receipt_number");

-- CreateIndex
CREATE UNIQUE INDEX "cancellation_receipts_order_id_key" ON "cancellation_receipts"("order_id");

-- CreateIndex
CREATE INDEX "cancellation_receipts_customer_id_cancelled_at_idx" ON "cancellation_receipts"("customer_id", "cancelled_at");

-- CreateIndex
CREATE UNIQUE INDEX "cancellation_receipts_financial_year_sequence_number_key" ON "cancellation_receipts"("financial_year", "sequence_number");

-- AddForeignKey
ALTER TABLE "pickup_requests" ADD CONSTRAINT "pickup_requests_door_surcharge_approved_by_admin_id_fkey" FOREIGN KEY ("door_surcharge_approved_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cancellation_receipts" ADD CONSTRAINT "cancellation_receipts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cancellation_receipts" ADD CONSTRAINT "cancellation_receipts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cancellation_receipts" ADD CONSTRAINT "cancellation_receipts_issued_by_admin_id_fkey" FOREIGN KEY ("issued_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

