-- A payment taken more than one way (cash and UPI, say), recorded on the order.
-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "payment_splits" JSONB;

