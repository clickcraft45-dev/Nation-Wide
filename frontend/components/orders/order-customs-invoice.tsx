"use client";

import { useState } from "react";
import { ScrollText } from "lucide-react";
import {
  KYC_DOCUMENT_LABELS,
  type CustomerDto,
  type OrderDto,
  type PickupRequestDto,
} from "@nationwide/shared-types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { countryName } from "@/components/orders/awb-label";
import { emptyBoxItem, type BoxForm } from "@/components/invoices/boxes-editor";
import {
  CustomsInvoiceBuilder,
  type CustomsInvoicePrefill,
} from "@/components/invoices/customs-invoice-builder";

const lines = (...parts: (string | null | undefined)[]) =>
  parts.map((p) => p?.trim() ?? "").filter(Boolean).join("\n");

/** "Aadhaar Number" to "AADHAAR NO.", the way the office prints it on the invoice. */
function idLabel(pickup: PickupRequestDto | null): string {
  const type = pickup?.kycDocument?.type;
  if (!type) return "AADHAAR NO.";
  const base = KYC_DOCUMENT_LABELS[type].replace(/ Number$/, "").replace(/ \(Normal\)$/, "");
  return `${base.toUpperCase()} NO.`;
}

/** The boxes as measured at the door (or as booked), each with the goods packed in it. */
function boxesFrom(pickup: PickupRequestDto | null): BoxForm[] {
  const packages = pickup?.verifiedPackages ?? pickup?.packages ?? [];
  const items = pickup?.items ?? [];
  const count = Math.max(packages.length, 1, ...items.map((i) => i.box ?? 1));
  return Array.from({ length: count }, (_, b) => {
    const pkg = packages[b];
    const inBox = items.filter((i) => (i.box ?? 1) === b + 1);
    return {
      weightKg: pkg?.weightKg ? String(pkg.weightKg) : "",
      dimensions:
        pkg?.lengthCm && pkg.widthCm && pkg.heightCm ? `${pkg.lengthCm}*${pkg.widthCm}*${pkg.heightCm}` : "",
      items:
        inBox.length > 0
          ? inBox.map((i) => ({
              description: i.description,
              quantity: String(i.quantity),
              rate: i.unitValue ? String(i.unitValue) : "",
            }))
          : [emptyBoxItem()],
    };
  });
}

/** Everything the order, its customer and its pickup already know, ready for the invoice. */
export function customsPrefill(
  order: OrderDto,
  customer: CustomerDto | null,
  pickup: PickupRequestDto | null,
): CustomsInvoicePrefill {
  const r = pickup?.recipient;
  const c = order.consignee;
  const country = pickup?.destCountry ?? c?.country ?? "";
  const pickupAddress = pickup
    ? lines(
        pickup.pickupAddressLine1,
        pickup.pickupAddressLine2,
        `${pickup.pickupCity}, ${pickup.pickupState} ${pickup.pickupPostalCode}`,
      )
    : "";
  const consigneeAddress = r
    ? lines(r.addressLine1, r.addressLine2, [r.city, r.state, r.postalCode].filter(Boolean).join(", "))
    : lines(c?.addressLine1, c?.addressLine2, [c?.city, c?.state, c?.postalCode].filter(Boolean).join(", "));

  return {
    consignorName: customer?.name ?? pickup?.customerName ?? order.customerName ?? "",
    // The address on their ID document first: customs matches it against the ID number.
    consignorAddress: customer?.permanentAddress || pickupAddress || customer?.address || "",
    consignorPhone: customer?.phone ?? pickup?.customerPhone ?? "",
    consignorIdLabel: idLabel(pickup),
    consignorIdNumber: pickup?.kycDocument?.number ?? "",
    consigneeName: r?.name ?? c?.name ?? "",
    consigneeAddress,
    consigneeCountry: country ? countryName(country).toUpperCase() : "",
    consigneePhone: r?.phone ?? c?.phone ?? "",
    boxes: boxesFrom(pickup),
    pickupId: pickup?.id ?? null,
    signature: pickup?.signature
      ? { signedByName: pickup.signature.signedByName, signedAt: pickup.signature.signedAt }
      : null,
  };
}

/**
 * One button on the order that opens the customs invoice already filled in from the order. Staff
 * fill any gaps, proceed to check it, then download the PDF. Nothing is saved.
 */
export function OrderCustomsInvoice({
  order,
  customer,
  pickup,
}: {
  order: OrderDto;
  customer: CustomerDto | null;
  pickup: PickupRequestDto | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="secondary" size="lg" onClick={() => setOpen(true)}>
        <ScrollText className="h-4 w-4" aria-hidden />
        Customs invoice
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <DialogContent
            title="Customs invoice"
            description="Filled in from this order. Fill any empty fields, proceed to check it, then download the PDF. Nothing is saved."
            className="max-w-3xl"
          >
            <CustomsInvoiceBuilder variant="order" prefill={customsPrefill(order, customer, pickup)} />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
