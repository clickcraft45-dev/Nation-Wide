-- A second phone number wherever a phone is taken.
ALTER TABLE "customers" ADD COLUMN "alternate_phone" TEXT;
ALTER TABLE "admin_users" ADD COLUMN "alternate_phone" TEXT;
ALTER TABLE "quotes" ADD COLUMN "origin_alt_phone" TEXT;
ALTER TABLE "quotes" ADD COLUMN "dest_alt_phone" TEXT;
ALTER TABLE "pickup_requests" ADD COLUMN "pickup_contact_alt_phone" TEXT;
