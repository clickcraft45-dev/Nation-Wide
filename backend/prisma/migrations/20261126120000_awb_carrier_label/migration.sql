-- ICL returns the carrier's own label (PdfLabel) besides its AWB print.
ALTER TABLE "awb_bookings" ADD COLUMN "carrier_label_pdf" BYTEA;
