-- The provider rows staff made by hand for the Xpresion resellers (codes WF, UNITED, ATLANTIC,
-- adapter "ManualAdapter", which no code registered) now track live through each reseller's own
-- Tracking API, and are the rows AWBs booked in admin > AWB are mapped under.
UPDATE "shipping_providers"
SET "adapter_class" = CASE "code"
      WHEN 'WF' THEN 'XpresionShippingProviderAdapter:WORLDFIRST'
      WHEN 'WORLDFIRST' THEN 'XpresionShippingProviderAdapter:WORLDFIRST'
      WHEN 'UNITED' THEN 'XpresionShippingProviderAdapter:UNITEDEXPRESS'
      WHEN 'UNITEDEXPRESS' THEN 'XpresionShippingProviderAdapter:UNITEDEXPRESS'
      WHEN 'ATLANTIC' THEN 'XpresionShippingProviderAdapter:ATLANTIC'
    END,
    "updated_at" = NOW()
WHERE "code" IN ('WF', 'WORLDFIRST', 'UNITED', 'UNITEDEXPRESS', 'ATLANTIC')
  AND "adapter_class" IN ('ManualAdapter', 'ManualShippingProviderAdapter');
