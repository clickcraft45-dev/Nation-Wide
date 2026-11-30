ALTER TABLE "coupons" ADD COLUMN "customer_id" TEXT;
ALTER TABLE "coupons" ADD COLUMN "once_per_customer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "coupons" ADD COLUMN "starts_at" TIMESTAMP(3);
ALTER TABLE "coupons" ADD COLUMN "min_order_amount" DOUBLE PRECISION;
ALTER TABLE "coupons" ADD COLUMN "note" TEXT;
CREATE INDEX "coupons_customer_id_idx" ON "coupons"("customer_id");
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
