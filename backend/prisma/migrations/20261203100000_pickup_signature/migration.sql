-- The customer's signature accepting the terms, taken at pickup or at the warehouse counter.
ALTER TABLE "pickup_requests" ADD COLUMN "signature_key" TEXT;
ALTER TABLE "pickup_requests" ADD COLUMN "signed_by_name" TEXT;
ALTER TABLE "pickup_requests" ADD COLUMN "signed_at" TIMESTAMP(3);
ALTER TABLE "pickup_requests" ADD COLUMN "signed_amount" DOUBLE PRECISION;
ALTER TABLE "pickup_requests" ADD COLUMN "signature_terms" TEXT;
