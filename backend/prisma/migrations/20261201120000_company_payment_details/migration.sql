-- Free-text payment instructions (UPI, bank account) printed on invoices.
ALTER TABLE "company_settings" ADD COLUMN "payment_details" TEXT;
