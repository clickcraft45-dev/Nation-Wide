-- CreateEnum
CREATE TYPE "AwbBookingStatus" AS ENUM ('SUCCESS', 'FAILED', 'UNKNOWN');

-- CreateTable
CREATE TABLE "awb_bookings" (
    "id" TEXT NOT NULL,
    "order_id" TEXT,
    "provider_code" TEXT NOT NULL,
    "customer_ref_no" TEXT NOT NULL,
    "status" "AwbBookingStatus" NOT NULL,
    "awb_no" TEXT,
    "forwarding_no" TEXT,
    "message" TEXT,
    "request" JSONB NOT NULL,
    "response" JSONB,
    "label_pdf" BYTEA,
    "performa_pdf" BYTEA,
    "box_label_pdf" BYTEA,
    "mapped_to_shipment" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "awb_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "awb_bookings_order_id_idx" ON "awb_bookings"("order_id");

-- CreateIndex
CREATE INDEX "awb_bookings_provider_code_awb_no_idx" ON "awb_bookings"("provider_code", "awb_no");

-- AddForeignKey
ALTER TABLE "awb_bookings" ADD CONSTRAINT "awb_bookings_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
