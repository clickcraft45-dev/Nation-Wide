"use client";

import { useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Download, PenLine, ScrollText } from "lucide-react";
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

/** What an order already knows, to start the invoice from instead of a blank form. */
export interface CustomsInvoicePrefill {
  consignorName?: string;
  consignorAddress?: string;
  consignorPhone?: string;
  consignorIdLabel?: string;
  consignorIdNumber?: string;
  consigneeName?: string;
  consigneeAddress?: string;
  consigneeCountry?: string;
  consigneePhone?: string;
  boxes?: BoxForm[];
  /** The pickup, so the customer's signature from it is printed in the signature box. */
  pickupId?: string | null;
  /** Who signed at the pickup and when; null when they have not signed. */
  signature?: { signedByName: string; signedAt: string } | null;
}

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

/** Why the form can't go further, and the field to put the cursor in. */
type Problem = { message: string; fieldId?: string };

/**
 * The invoice that goes in the box with a personal international shipment: consignor, consignee,
 * each box with its weight and size, and the goods with their declared value. Typed here and
 * downloaded as a PDF in the office's usual layout. Nothing is stored and no GST number is used.
 *
 * On the Invoices page it is a card with one download button (`panel` adds collapse and enlarge).
 * On an order (`variant="order"`) it starts filled in from the order, every field must be filled,
 * and Proceed shows a summary to check before the PDF is downloaded.
 */
export function CustomsInvoiceBuilder({
  panel,
  variant = "card",
  prefill,
}: {
  panel?: PanelState;
  variant?: "card" | "order";
  prefill?: CustomsInvoicePrefill;
} = {}) {
  const strict = variant === "order";
  const p = strict ? "oci" : "ci";
  const { showToast } = useToast();
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [step, setStep] = useState<"edit" | "review">("edit");

  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayIso);

  const [consignorName, setConsignorName] = useState(prefill?.consignorName ?? "");
  const [consignorAddress, setConsignorAddress] = useState(prefill?.consignorAddress ?? "");
  const [consignorPhone, setConsignorPhone] = useState(prefill?.consignorPhone ?? "");
  const [consignorIdLabel, setConsignorIdLabel] = useState(prefill?.consignorIdLabel ?? "AADHAAR NO.");
  const [consignorIdNumber, setConsignorIdNumber] = useState(prefill?.consignorIdNumber ?? "");

  const [consigneeName, setConsigneeName] = useState(prefill?.consigneeName ?? "");
  const [consigneeAddress, setConsigneeAddress] = useState(prefill?.consigneeAddress ?? "");
  const [consigneeCountry, setConsigneeCountry] = useState(prefill?.consigneeCountry ?? "");
  const [consigneePhone, setConsigneePhone] = useState(prefill?.consigneePhone ?? "");

  const [countryOfOrigin, setCountryOfOrigin] = useState("INDIA");
  const [terms, setTerms] = useState(CUSTOMS_INVOICE_DEFAULT_TERMS);
  const [totalWeight, setTotalWeight] = useState("");
  const [buyer, setBuyer] = useState("");
  const [vesselFlightNo, setVesselFlightNo] = useState("");
  const [portOfDischarge, setPortOfDischarge] = useState("");
  // Blank means the standard declaration with the destination filled in.
  const [declaration, setDeclaration] = useState("");

  const [boxes, setBoxes] = useState<BoxForm[]>(
    prefill?.boxes && prefill.boxes.length > 0 ? prefill.boxes : [emptyBox()],
  );

  const destination = consigneeCountry.trim();
  const boxWeight = boxesWeight(boxes);
  const grandTotal = boxesValue(boxes);
  const weightShown = totalWeight.trim() ? num(totalWeight) : boxWeight;
  const signature = prefill?.signature ?? null;

  function validate(): Problem | null {
    if (consignorName.trim().length < 2)
      return { message: "Enter the consignor's name.", fieldId: `${p}-cr-name` };
    if (consignorAddress.trim().length < 3)
      return { message: "Enter the consignor's address.", fieldId: `${p}-cr-addr` };
    if (strict && !consignorPhone.trim())
      return { message: "Enter the consignor's phone number.", fieldId: `${p}-cr-ph` };
    if (strict && !consignorIdLabel.trim())
      return { message: "Enter the consignor's ID type.", fieldId: `${p}-cr-idl` };
    if (strict && !consignorIdNumber.trim())
      return { message: "Enter the consignor's ID number.", fieldId: `${p}-cr-id` };
    if (consigneeName.trim().length < 2)
      return { message: "Enter the consignee's name.", fieldId: `${p}-ce-name` };
    if (consigneeAddress.trim().length < 3)
      return { message: "Enter the consignee's address.", fieldId: `${p}-ce-addr` };
    if (destination.length < 2)
      return { message: "Enter the consignee's country.", fieldId: `${p}-ce-country` };
    if (strict && !consigneePhone.trim())
      return { message: "Enter the consignee's phone number.", fieldId: `${p}-ce-ph` };
    if (strict && !countryOfOrigin.trim())
      return { message: "Enter the country of origin.", fieldId: `${p}-origin` };
    if (strict && !terms.trim()) return { message: "Enter the terms.", fieldId: `${p}-terms` };
    if (totalWeight.trim() && !(num(totalWeight) > 0))
      return { message: "Total weight must be a number above 0.", fieldId: `${p}-total-wt` };
    for (const [b, box] of boxes.entries()) {
      const name = `Box ${b + 1}`;
      if (strict && !(num(box.weightKg) > 0))
        return { message: `Enter ${name}'s weight.`, fieldId: `${p}-b${b}-wt` };
      if (strict && !box.dimensions.trim())
        return { message: `Enter ${name}'s size.`, fieldId: `${p}-b${b}-dim` };
      if (!box.items.some((i) => i.description.trim()))
        return { message: `${name} has no items. Add what is inside it.` };
      if (strict) {
        for (const [it, item] of box.items.entries()) {
          const blank = !item.description.trim() && !item.quantity.trim() && !item.rate.trim();
          if (blank) continue;
          const row = `${name}, item ${it + 1}`;
          if (!item.description.trim()) return { message: `${row}: describe the goods.` };
          if (!(num(item.quantity) > 0)) return { message: `${row}: enter the quantity.` };
          if (!(num(item.rate) > 0)) return { message: `${row}: enter the rate in rupees.` };
        }
      }
    }
    return null;
  }

  /** Shows the first problem and moves the cursor to its field; true when the form is complete. */
  function check(): boolean {
    const why = validate();
    setProblem(why?.message ?? null);
    if (why?.fieldId) document.getElementById(why.fieldId)?.focus();
    return why === null;
  }

  function proceed() {
    if (!check()) return;
    setDownloaded(false);
    setStep("review");
  }

  async function download() {
    if (!check()) {
      setStep("edit");
      return;
    }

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
      ...(signature && prefill?.pickupId ? { pickupId: prefill.pickupId } : {}),
    };

    setIsDownloading(true);
    try {
      const { blob } = await apiClient.postBlob("/admin/invoices/customs/pdf", body);
      if (blob.size === 0) throw new Error("Empty PDF");
      const name = consigneeName.trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
      downloadBlob(blob, `invoice-${name || "customs"}-${invoiceDate}.pdf`);
      setDownloaded(true);
      showToast({ variant: "success", title: "Invoice downloaded" });
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't create the invoice.") });
    } finally {
      setIsDownloading(false);
    }
  }

  const problemNote = problem && (
    <p role="alert" className="text-sm text-danger">
      {problem}
    </p>
  );

  const totals = (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-primary/5 px-3 py-2">
      <span className="text-sm text-muted-foreground">
        {boxes.length} {boxes.length === 1 ? "box" : "boxes"} · {weightShown.toFixed(2)} kg
      </span>
      <span className="text-sm font-semibold tabular-nums text-foreground">Total ₹{inr(grandTotal)}</span>
    </div>
  );

  const form = (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={`${p}-no`} label="Invoice no. (optional)" value={invoiceNumber} onChange={setInvoiceNumber} />
        <div className="space-y-1">
          <Label htmlFor={`${p}-date`}>Date</Label>
          <DateField id={`${p}-date`} title="Invoice date" value={invoiceDate} onChange={setInvoiceDate} />
        </div>
      </div>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-foreground">Consignor (sender)</legend>
        <Field id={`${p}-cr-name`} label="Name" value={consignorName} onChange={setConsignorName} />
        <div className="space-y-1">
          <Label htmlFor={`${p}-cr-addr`}>Address (one line per row)</Label>
          <textarea
            id={`${p}-cr-addr`}
            rows={3}
            className={TEXTAREA}
            value={consignorAddress}
            onChange={(e) => setConsignorAddress(e.target.value)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id={`${p}-cr-ph`} label="Phone" inputMode="tel" value={consignorPhone} onChange={setConsignorPhone} placeholder="+91" />
          <Field id={`${p}-cr-idl`} label="ID type" value={consignorIdLabel} onChange={setConsignorIdLabel} />
          <Field id={`${p}-cr-id`} label="ID number" value={consignorIdNumber} onChange={setConsignorIdNumber} />
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-foreground">Consignee (receiver)</legend>
        <Field id={`${p}-ce-name`} label="Name" value={consigneeName} onChange={setConsigneeName} />
        <div className="space-y-1">
          <Label htmlFor={`${p}-ce-addr`}>Address (one line per row)</Label>
          <textarea
            id={`${p}-ce-addr`}
            rows={3}
            className={TEXTAREA}
            value={consigneeAddress}
            onChange={(e) => setConsigneeAddress(e.target.value)}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`${p}-ce-country`} label="Country" value={consigneeCountry} onChange={setConsigneeCountry} />
          <Field id={`${p}-ce-ph`} label="Phone" inputMode="tel" value={consigneePhone} onChange={setConsigneePhone} />
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-foreground">Shipment</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id={`${p}-origin`} label="Country of origin" value={countryOfOrigin} onChange={setCountryOfOrigin} />
          <Field id={`${p}-terms`} label="Terms" value={terms} onChange={setTerms} />
          <Field
            id={`${p}-total-wt`}
            label="Total weight, kg"
            inputMode="decimal"
            value={totalWeight}
            onChange={setTotalWeight}
            placeholder={boxWeight ? boxWeight.toFixed(2) : "Sum of boxes"}
          />
          <Field id={`${p}-flight`} label="Vessel / flight no. (optional)" value={vesselFlightNo} onChange={setVesselFlightNo} />
          <Field id={`${p}-pod`} label="Port of discharge (optional)" value={portOfDischarge} onChange={setPortOfDischarge} />
          <Field id={`${p}-buyer`} label="Buyer, if not consignee (optional)" value={buyer} onChange={setBuyer} />
        </div>
      </fieldset>

      <BoxesEditor idPrefix={p} boxes={boxes} onChange={setBoxes} />

      <div className="space-y-1">
        <Label htmlFor={`${p}-decl`}>Declaration (optional)</Label>
        <textarea
          id={`${p}-decl`}
          rows={4}
          className={TEXTAREA}
          placeholder={customsInvoiceDefaultDeclaration(destination)}
          value={declaration}
          onChange={(e) => setDeclaration(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">Left blank, the standard wording above is printed.</p>
      </div>

      {totals}
      {problemNote}
    </div>
  );

  if (!strict) {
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
          {form}
          <Button onClick={download} isLoading={isDownloading} disabled={isDownloading}>
            <Download className="h-4 w-4" aria-hidden />
            Download invoice PDF
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (step === "edit") {
    return (
      <div className="space-y-6">
        {form}
        <div className="flex justify-end">
          <Button size="lg" onClick={proceed}>
            Proceed
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      </div>
    );
  }

  const consigneeLines = consigneeAddress.split("\n").map((l) => l.trim()).filter(Boolean);
  const consignorLines = consignorAddress.split("\n").map((l) => l.trim()).filter(Boolean);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Party title="Consignor">
          <p className="font-medium text-foreground">{consignorName.trim()}</p>
          {consignorLines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          <p>{consignorPhone.trim()}</p>
          <p>
            {consignorIdLabel.trim()} <span className="font-mono text-foreground">{consignorIdNumber.trim()}</span>
          </p>
        </Party>
        <Party title="Consignee">
          <p className="font-medium text-foreground">{consigneeName.trim()}</p>
          {consigneeLines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
          <p>{destination}</p>
          <p>{consigneePhone.trim()}</p>
        </Party>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-border p-3 text-sm sm:grid-cols-4">
        <Fact label="Invoice no." value={invoiceNumber.trim() || "None"} />
        <Fact label="Date" value={invoiceDate} />
        <Fact label="Origin" value={countryOfOrigin.trim()} />
        <Fact label="Terms" value={terms.trim()} />
      </dl>

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-sm">
          <caption className="sr-only">Boxes and goods on the invoice</caption>
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Box</th>
              <th scope="col" className="px-3 py-2 font-medium">Goods</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Qty</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Value, ₹</th>
            </tr>
          </thead>
          <tbody>
            {boxes.flatMap((box, b) =>
              box.items
                .filter((i) => i.description.trim())
                .map((item, it) => (
                  <tr key={`${b}-${it}`} className="border-t border-border">
                    <td className="whitespace-nowrap px-3 py-2 align-top text-muted-foreground">
                      {it === 0 ? (
                        <>
                          Box {b + 1}
                          <span className="block text-xs">
                            {num(box.weightKg).toFixed(2)} kg · {box.dimensions.trim()}
                          </span>
                        </>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-foreground">{item.description.trim()}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{num(item.quantity)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">
                      {inr(num(item.quantity) * num(item.rate))}
                    </td>
                  </tr>
                )),
            )}
          </tbody>
        </table>
      </div>

      {totals}
      {problemNote}

      <p className="flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground">
        <PenLine className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {signature ? (
          <span>
            The signature <span className="font-medium text-foreground">{signature.signedByName}</span> gave at
            pickup on {new Date(signature.signedAt).toLocaleDateString("en-IN")} is printed in the signature box.
          </span>
        ) : (
          <span>No signature was taken at pickup, so the signature box is left blank to sign by hand.</span>
        )}
      </p>

      <p className="text-xs text-muted-foreground">
        Nothing is saved. Closing this window discards the invoice, so download it before you close.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="secondary" size="lg" onClick={() => setStep("edit")} disabled={isDownloading}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to edit
        </Button>
        <div className="flex items-center gap-3">
          {downloaded && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> Downloaded
            </span>
          )}
          <Button size="lg" onClick={download} isLoading={isDownloading} disabled={isDownloading}>
            <Download className="h-4 w-4" aria-hidden />
            {downloaded ? "Download again" : "Download invoice PDF"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Party({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-0.5 rounded-xl border border-border p-3 text-sm text-muted-foreground">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-foreground">{value}</dd>
    </div>
  );
}
