-- World First, Atlantic and United Express AWBs now track live through each reseller's own
-- Tracking API. Provider rows created before this (with the no-scans manual adapter) switch over.
UPDATE "shipping_providers"
SET "adapter_class" = 'XpresionShippingProviderAdapter:' || "code", "updated_at" = NOW()
WHERE "code" IN ('WORLDFIRST', 'ATLANTIC', 'UNITEDEXPRESS')
  AND "adapter_class" = 'ManualShippingProviderAdapter';
