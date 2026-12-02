"use client";

import { useState } from "react";
import { Download, ScrollText } from "lucide-react";
import {
  customsInvoiceDefaultDeclaration,
  CUSTOMS_INVOICE_DEFAULT_TERMS,
  type CustomsInvoiceDto,
} from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field";
import { todayIso } from "@/components/ui/calendar";
import { useToast } from "@/components/ui/toast";
import { downloadBlob } from "@/lib/utils/download-blob";
import { PanelControls, type PanelState } from "@/components/invoices/panel-controls";
import {
  BoxesEditor,
  boxNum as num,
  boxesValue,
  boxesWeight,
  emptyBox,
  inr2 as inr,
  toBoxesPayload,
  type BoxForm,
} from "@/components/invoices/boxes-editor";

const TEXTAREA =
  "glass-field w-full rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A labelled text input, laid out the same everywhere in this form. */
function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  className,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  inputMode?: "decimal" | "numeric" | "tel";
}) {
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        inputMode={inputMode}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/**
 * The invoice that goes in the box with a personal international shipment: consignor, consignee,
 * each box with its weight and size, and the goods with their declared value. Typed here and
 * downloaded as a PDF in the office's usual layout. Nothing is stored and no GST number is used.
 */
/** `panel` adds collapse and enlarge, when the page offers them. */
export function CustomsInvoiceBuilder({ panel }: { panel?: PanelState } = {}) {
  const { showToast } = useToast();
  const [isDownloading, setIsDownloading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayIso);

  const [consignorName, setConsignorName] = useState("");
  const [consignorAddress, setConsignorAddress] = useState("");
  const [consignorPhone, setConsignorPhone] = useState("");
  const [consignorIdLabel, setConsignorIdLabel] = useState("AADHAAR NO.");
  const [consignorIdNumber, setConsignorIdNumber] = useState("");

  const [consigneeName, setConsigneeName] = useState("");
  const [consigneeAddress, setConsigneeAddress] = useState("");
  const [consigneeCountry, setConsigneeCountry] = useState("");
  const [consigneePhone, setConsigneePhone] = useState("");

  const [countryOfOrigin, setCountryOfOrigin] = useState("INDIA");
  const [terms, setTerms] = useState(CUSTOMS_INVOICE_DEFAULT_TERMS);
  const [totalWeight, setTotalWeight] = useState("");
  const [buyer, setBuyer] = useState("");
  const [vesselFlightNo, setVesselFlightNo] = useState("");
  const [portOfDischarge, setPortOfDischarge] = useState("");
  // Blank means the standard declaration with the destination filled in.
  const [declaration, setDeclaration] = useState("");

  const [boxes, setBoxes] = useState<BoxForm[]>([emptyBox()]);

  const destination = consigneeCountry.trim();
  const boxWeight = boxesWeight(boxes);
  const grandTotal = boxesValue(boxes);

  function validate(): string | null {
    if (consignorName.trim().length < 2) return "Enter the consignor's name.";
    if (consignorAddress.trim().length < 3) return "Enter the consignor's address.";
    if (consigneeName.trim().length < 2) return "Enter the consignee's name.";
    if (consigneeAddress.trim().length < 3) return "Enter the consignee's address.";
    if (destination.length < 2) return "Enter the consignee's country.";
    for (const [b, box] of boxes.entries()) {
      if (!box.items.some((i) => i.description.trim()))
        return `Box ${b + 1} has no items. Add what is inside it.`;
    }
    return null;
  }

  async function download() {
    const why = validate();
    setProblem(why);
    if (why) return;

    const body: CustomsInvoiceDto = {
      invoiceNumber: invoiceNumber.trim() || null,
      invoiceDate,
      consignorName: consignorName.trim(),
      consignorAddress: consignorAddress.trim(),
      consignorPhone: consignorPhone.trim() || null,
      consignorIdLabel: consignorIdLabel.trim() || null,
      consignorIdNumber: consignorIdNumber.trim() || null,
      consigneeName: consigneeName.trim(),
      consigneeAddress: consigneeAddress.trim(),
      consigneeCountry: destination,
      consigneePhone: consigneePhone.trim() || null,
      buyer: buyer.trim() || null,
      countryOfOrigin: countryOfOrigin.trim() || "INDIA",
      countryOfDestination: destination,
      terms: terms.trim() || null,
      vesselFlightNo: vesselFlightNo.trim() || null,
      portOfLoading: countryOfOrigin.trim() || "INDIA",
      portOfDischarge: portOfDischarge.trim() || null,
      finalDestination: destination,
      totalWeightKg: totalWeight.trim() ? num(totalWeight) : null,
      boxes: toBoxesPayload(boxes),
      declaration: declaration.trim() || null,
    };

    setIsDownloading(true);
    try {
      const { blob } = await apiClient.postBlob("/admin/invoices/customs/pdf", body);
      if (blob.size === 0) throw new Error("Empty PDF");
      const name = consigneeName.trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
      downloadBlob(blob, `invoice-${name || "customs"}-${invoiceDate}.pdf`);
      showToast({ variant: "success", title: "Invoice downloaded" });
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't create the invoice.") });
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <Card className="glass-sheen">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <ScrollText className="h-4 w-4" aria-hidden />
          </div>
          <div className="min-w-0">
            <CardTitle className="text-foreground">Customs invoice</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              The invoice that goes with a personal shipment. Fill it in and download the PDF.
            </p>
          </div>
        </div>
        {panel && <PanelControls title="customs invoice" bodyId="customs-builder-body" {...panel} />}
      </CardHeader>
      <CardContent id="customs-builder-body" hidden={panel?.collapsed} className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="ci-no" label="Invoice no. (optional)" value={invoiceNumber} onChange={setInvoiceNumber} />
          <div className="space-y-1">
            <Label htmlFor="ci-date">Date</Label>
            <DateField id="ci-date" title="Invoice date" value={invoiceDate} onChange={setInvoiceDate} />
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">Consignor (sender)</legend>
          <Field id="ci-cr-name" label="Name" value={consignorName} onChange={setConsignorName} />
          <div className="space-y-1">
            <Label htmlFor="ci-cr-addr">Address (one line per row)</Label>
            <textarea
              id="ci-cr-addr"
              rows={3}
              className={TEXTAREA}
              value={consignorAddress}
              onChange={(e) => setConsignorAddress(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="ci-cr-ph" label="Phone" inputMode="tel" value={consignorPhone} onChange={setConsignorPhone} placeholder="+91" />
            <Field id="ci-cr-idl" label="ID type" value={consignorIdLabel} onChange={setConsignorIdLabel} />
            <Field id="ci-cr-id" label="ID number" value={consignorIdNumber} onChange={setConsignorIdNumber} />
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">Consignee (receiver)</legend>
          <Field id="ci-ce-name" label="Name" value={consigneeName} onChange={setConsigneeName} />
          <div className="space-y-1">
            <Label htmlFor="ci-ce-addr">Address (one line per row)</Label>
            <textarea
              id="ci-ce-addr"
              rows={3}
              className={TEXTAREA}
              value={consigneeAddress}
              onChange={(e) => setConsigneeAddress(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="ci-ce-country" label="Country" value={consigneeCountry} onChange={setConsigneeCountry} />
            <Field id="ci-ce-ph" label="Phone" inputMode="tel" value={consigneePhone} onChange={setConsigneePhone} />
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">Shipment</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="ci-origin" label="Country of origin" value={countryOfOrigin} onChange={setCountryOfOrigin} />
            <Field id="ci-terms" label="Terms" value={terms} onChange={setTerms} />
            <Field
              id="ci-total-wt"
              label="Total weight, kg"
              inputMode="decimal"
              value={totalWeight}
              onChange={setTotalWeight}
              placeholder={boxWeight ? boxWeight.toFixed(2) : "Sum of boxes"}
            />
            <Field id="ci-flight" label="Vessel / flight no. (optional)" value={vesselFlightNo} onChange={setVesselFlightNo} />
            <Field id="ci-pod" label="Port of discharge (optional)" value={portOfDischarge} onChange={setPortOfDischarge} />
            <Field id="ci-buyer" label="Buyer, if not consignee (optional)" value={buyer} onChange={setBuyer} />
          </div>
        </fieldset>

        <BoxesEditor idPrefix="ci" boxes={boxes} onChange={setBoxes} />

        <div className="space-y-1">
          <Label htmlFor="ci-decl">Declaration (optional)</Label>
          <textarea
            id="ci-decl"
            rows={4}
            className={TEXTAREA}
            placeholder={customsInvoiceDefaultDeclaration(destination)}
            value={declaration}
            onChange={(e) => setDeclaration(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">Left blank, the standard wording above is printed.</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary/5 px-3 py-2">
          <span className="text-sm text-muted-foreground">
            {boxes.length} {boxes.length === 1 ? "box" : "boxes"} ·{" "}
            {(totalWeight.trim() ? num(totalWeight) : boxWeight).toFixed(2)} kg
          </span>
          <span className="text-sm font-semibold tabular-nums text-foreground">
            Total ₹{inr(grandTotal)}
          </span>
        </div>

        {problem && (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        )}

        <Button onClick={download} isLoading={isDownloading} disabled={isDownloading}>
          <Download className="h-4 w-4" aria-hidden />
          Download invoice PDF
        </Button>
      </CardContent>
    </Card>
  );
}
