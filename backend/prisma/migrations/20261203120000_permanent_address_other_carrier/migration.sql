-- The address on the customer's ID document (Aadhaar), taken down by the pickup partner.
ALTER TABLE "customers" ADD COLUMN "permanent_address" TEXT;

-- "Others": a carrier with no integration. Staff map its AWB with that carrier's tracking link
-- (kept in external_tracking_numbers.raw_metadata), and tracking it on our site redirects there.
INSERT INTO "shipping_providers" ("id", "code", "name", "adapter_class", "is_active", "config", "created_at", "updated_at")
VALUES (gen_random_uuid(), 'OTHER', 'Others', 'ManualAdapter', true, '{}', NOW(), NOW())
ON CONFLICT ("code") DO NOTHING;
