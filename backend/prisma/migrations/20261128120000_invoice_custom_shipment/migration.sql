-- Consignor, consignee and shipment details typed on the GST invoice builder.
ALTER TABLE "invoices" ADD COLUMN "custom_shipment" JSONB;
