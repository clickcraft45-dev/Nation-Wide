"use client";

import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import type {
  CustomInvoiceBillToDto,
  CustomInvoiceShipmentDto,
  CustomerDto,
  InvoiceDto,
} from "@nationwide/shared-types";
import { CUSTOMS_INVOICE_DEFAULT_TERMS } from "@nationwide/shared-types";
import { ApiError, apiClient, errorMessage } from "@/lib/api-client";
import { downloadBlob } from "@/lib/utils/download-blob";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import { CustomerPicker } from "@/components/customers/customer-picker";
import {
  BoxesEditor,
  boxNum as num,
  boxesWeight,
  emptyBox,
  toBoxesPayload,
  type BoxForm,
} from "@/components/invoices/boxes-editor";

const TEXTAREA =
  "glass-field w-full rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const CARRIERS = ["DHL", "DHL Express", "FedEx", "UPS", "Aramex"];

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  className,
  inputMode,
  list,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  inputMode?: "decimal" | "numeric" | "tel";
  list?: string;
}) {
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        inputMode={inputMode}
        placeholder={placeholder}
        list={list}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// "consignor" bills the sender typed below, so no customer has to exist or be picked.
type BillMode = "consignor" | "account" | "typed";

/**
 * A numbered GST tax invoice built by hand, laid out like the customs invoice: who it is billed
 * to, the consignor and consignee, how the shipment travels, its boxes and what is in them, and
 * the amount charged. Every field typed here is printed on the PDF, which downloads on issue.
 */
export function GstInvoiceBuilder({
  customers,
  onIssued,
}: {
  customers: CustomerDto[];
  onIssued: () => void;
}) {
  const { showToast } = useToast();
  const [isIssuing, setIsIssuing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const [billMode, setBillMode] = useState<BillMode>("consignor");
  const [customerId, setCustomerId] = useState("");
  const [billName, setBillName] = useState("");
  const [billLegalName, setBillLegalName] = useState("");
  const [billPhone, setBillPhone] = useState("");
  const [billAddress, setBillAddress] = useState("");
  const [billGstin, setBillGstin] = useState("");

  const [consignorName, setConsignorName] = useState("");
  const [consignorLegalName, setConsignorLegalName] = useState("");
  const [consignorAddress, setConsignorAddress] = useState("");
  const [consignorPhone, setConsignorPhone] = useState("");
  const [consignorEmail, setConsignorEmail] = useState("");
  const [consignorIdLabel, setConsignorIdLabel] = useState("AADHAAR NO.");
  const [consignorIdNumber, setConsignorIdNumber] = useState("");

  const [consigneeName, setConsigneeName] = useState("");
  const [consigneeAddress, setConsigneeAddress] = useState("");
  const [consigneeCountry, setConsigneeCountry] = useState("");
  const [consigneePhone, setConsigneePhone] = useState("");
  const [consigneeEmail, setConsigneeEmail] = useState("");
  // Blank prints today's date; a past date is for an invoice raised after the fact.
  const [invoiceDate, setInvoiceDate] = useState("");

  const [countryOfOrigin, setCountryOfOrigin] = useState("INDIA");
  const [awbNumber, setAwbNumber] = useState("");
  const [carrier, setCarrier] = useState("");
  const [service, setService] = useState("");
  const [terms, setTerms] = useState(CUSTOMS_INVOICE_DEFAULT_TERMS);
  const [chargeableWeight, setChargeableWeight] = useState("");

  const [boxes, setBoxes] = useState<BoxForm[]>([emptyBox()]);

  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("");

  const customer = customers.find((c) => c.id === customerId) ?? null;
  const boxWeight = boxesWeight(boxes);

  /** The consignor is usually who pays: copy the billed-to details across. */
  function consignorFromBillTo() {
    if (billMode === "account" && customer) {
      setConsignorName(customer.name);
      setConsignorPhone(customer.phone ?? "");
      setConsignorAddress(customer.address ?? "");
    } else {
      setConsignorName(billName);
      setConsignorLegalName(billLegalName);
      setConsignorPhone(billPhone);
      setConsignorAddress(billAddress);
    }
  }

  function validate(): string | null {
    if (billMode === "account" && !customerId) return "Pick the customer the invoice is billed to.";
    if (billMode === "typed" && billName.trim().length < 2) return "Enter who the invoice is billed to.";
    if (consignorName.trim().length < 2) return "Enter the consignor's name.";
    if (consigneeName.trim().length < 2) return "Enter the consignee's name.";
    if (consigneeCountry.trim().length < 2) return "Enter the consignee's country.";
    if (!(num(amount) > 0)) return "Enter the amount charged, including GST.";
    return null;
  }

  function reset() {
    setCustomerId("");
    setBillName("");
    setBillLegalName("");
    setConsignorLegalName("");
    setBillPhone("");
    setBillAddress("");
    setBillGstin("");
    setConsignorName("");
    setConsignorAddress("");
    setConsignorPhone("");
    setConsignorIdNumber("");
    setConsignorEmail("");
    setConsigneeEmail("");
    setInvoiceDate("");
    setConsigneeName("");
    setConsigneeAddress("");
    setConsigneeCountry("");
    setConsigneePhone("");
    setAwbNumber("");
    setService("");
    setChargeableWeight("");
    setBoxes([emptyBox()]);
    setAmount("");
    setDescription("");
    setPlaceOfSupply("");
  }

  async function issue() {
    const why = validate();
    setProblem(why);
    if (why) return;

    const shipment: CustomInvoiceShipmentDto = {
      consignor: {
        name: consignorName.trim(),
        legalName: consignorLegalName.trim() || null,
        address: consignorAddress.trim() || null,
        phone: consignorPhone.trim() || null,
        email: consignorEmail.trim() || null,
        idLabel: consignorIdLabel.trim() || null,
        idNumber: consignorIdNumber.trim() || null,
      },
      consignee: {
        name: consigneeName.trim(),
        address: consigneeAddress.trim() || null,
        country: consigneeCountry.trim(),
        phone: consigneePhone.trim() || null,
        email: consigneeEmail.trim() || null,
      },
      countryOfOrigin: countryOfOrigin.trim() || null,
      awbNumber: awbNumber.trim() || null,
      carrier: carrier.trim() || null,
      service: service.trim() || null,
      terms: terms.trim() || null,
      chargeableWeightKg: chargeableWeight.trim() ? num(chargeableWeight) : null,
    };
    // Billing the consignor sends no bill-to: the server bills the consignor, and the only thing
    // worth carrying across is the buyer's GSTIN when one was typed.
    const billTo: CustomInvoiceBillToDto | undefined =
      billMode === "typed"
        ? {
            name: billName.trim(),
            legalName: billLegalName.trim() || null,
            phone: billPhone.trim() || undefined,
            address: billAddress.trim() || null,
            gstin: billGstin.trim().toUpperCase() || null,
          }
        : undefined;
    const filledBoxes = toBoxesPayload(boxes).filter((b) => b.items.length > 0 || b.weightKg > 0);

    setIsIssuing(true);
    try {
      const invoice = await apiClient.post<InvoiceDto>("/admin/invoices/custom", {
        customerId: billMode === "account" ? customerId : undefined,
        billTo,
        shipment,
        grossAmount: num(amount),
        description: description.trim() || undefined,
        boxes: filledBoxes.length ? filledBoxes : undefined,
        placeOfSupplyState: placeOfSupply.trim() || undefined,
        invoiceDate: invoiceDate || undefined,
      });
      showToast({ variant: "success", title: `Issued ${invoice.invoiceNumber}` });
      reset();
      onIssued();
      // The PDF is what the office hands over, so it comes down straight away.
      try {
        const { blob } = await apiClient.getBlob(`/admin/invoices/${invoice.id}/pdf`);
        if (blob.size === 0) throw new ApiError(500, "Empty PDF body");
        downloadBlob(blob, `${invoice.invoiceNumber.replace(/\//g, "-")}.pdf`);
      } catch {
        showToast({ variant: "error", title: `${invoice.invoiceNumber} was issued. Download it from the list below.` });
      }
    } catch (err) {
      setProblem(errorMessage(err, "Couldn't issue the invoice."));
    } finally {
      setIsIssuing(false);
    }
  }

  return (
    <Card className="glass-sheen">
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-red text-white">
            <FilePlus2 className="h-4 w-4" aria-hidden />
          </div>
          <div>
            <CardTitle className="text-foreground">GST invoice builder</CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              A numbered tax invoice for a shipment, with consignor, consignee and boxes. Every field prints on the PDF.
            </p>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">Billed to</legend>
          <div className="w-fit">
            <SegmentedControl<BillMode>
              ariaLabel="Billed to"
              options={[
                { value: "consignor", label: "Same as consignor" },
                { value: "account", label: "Customer account" },
                { value: "typed", label: "Someone else" },
              ]}
              value={billMode}
              onChange={setBillMode}
            />
          </div>
          {billMode === "consignor" ? (
            <p className="text-xs text-muted-foreground">
              The invoice is billed to the consignor you enter below. No customer account is needed.
            </p>
          ) : billMode === "account" ? (
            <CustomerPicker id="gb-customer" customers={customers} value={customerId} onChange={setCustomerId} />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field id="gb-bill-name" label="Name" value={billName} onChange={setBillName} />
              <Field
                id="gb-bill-legal"
                label="Legal name (optional)"
                value={billLegalName}
                onChange={setBillLegalName}
                placeholder="As registered; printed on the invoice"
              />
              <Field id="gb-bill-phone" label="Phone (optional)" inputMode="tel" value={billPhone} onChange={setBillPhone} placeholder="+91" />
              <Field id="gb-bill-addr" label="Address (optional)" value={billAddress} onChange={setBillAddress} />
              <Field
                id="gb-bill-gstin"
                label="GSTIN (optional)"
                value={billGstin}
                onChange={setBillGstin}
                placeholder="Blank for an unregistered buyer"
              />
            </div>
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="flex w-full flex-wrap items-center justify-between gap-2 text-sm font-semibold text-foreground">
            Consignor (sender)
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={consignorFromBillTo}
              disabled={billMode === "consignor" || (billMode === "account" ? !customer : !billName.trim())}
            >
              Copy from billed to
            </Button>
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="gb-cr-name" label="Name" value={consignorName} onChange={setConsignorName} />
            <Field
              id="gb-cr-legal"
              label="Legal name (optional)"
              value={consignorLegalName}
              onChange={setConsignorLegalName}
              placeholder="As registered"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="gb-cr-addr">Address (one line per row)</Label>
            <textarea
              id="gb-cr-addr"
              rows={3}
              className={TEXTAREA}
              value={consignorAddress}
              onChange={(e) => setConsignorAddress(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="gb-cr-ph" label="Phone" inputMode="tel" value={consignorPhone} onChange={setConsignorPhone} placeholder="+91" />
            <Field id="gb-cr-em" label="Email (optional)" value={consignorEmail} onChange={setConsignorEmail} />
          </div>
          {billMode === "consignor" && (
            <Field
              id="gb-bill-gstin2"
              label="Buyer GSTIN (optional)"
              value={billGstin}
              onChange={setBillGstin}
              placeholder="Blank for an unregistered buyer"
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="gb-cr-idl" label="ID type" value={consignorIdLabel} onChange={setConsignorIdLabel} />
            <Field id="gb-cr-id" label="ID number" value={consignorIdNumber} onChange={setConsignorIdNumber} />
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">Consignee (receiver)</legend>
          <Field id="gb-ce-name" label="Name" value={consigneeName} onChange={setConsigneeName} />
          <div className="space-y-1">
            <Label htmlFor="gb-ce-addr">Address (one line per row)</Label>
            <textarea
              id="gb-ce-addr"
              rows={3}
              className={TEXTAREA}
              value={consigneeAddress}
              onChange={(e) => setConsigneeAddress(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="gb-ce-country" label="Country" value={consigneeCountry} onChange={setConsigneeCountry} />
            <Field id="gb-ce-ph" label="Phone" inputMode="tel" value={consigneePhone} onChange={setConsigneePhone} />
            <Field id="gb-ce-em" label="Email (optional)" value={consigneeEmail} onChange={setConsigneeEmail} />
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">Shipment</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="gb-origin" label="Country of origin" value={countryOfOrigin} onChange={setCountryOfOrigin} />
            <Field id="gb-awb" label="AWB number (optional)" value={awbNumber} onChange={setAwbNumber} />
            <Field id="gb-carrier" label="Carrier (optional)" value={carrier} onChange={setCarrier} list="gb-carriers" />
            <Field id="gb-service" label="Service (optional)" value={service} onChange={setService} placeholder="e.g. Express Saver" />
            <Field id="gb-terms" label="Terms" value={terms} onChange={setTerms} />
            <Field
              id="gb-chg-wt"
              label="Chargeable weight, kg"
              inputMode="decimal"
              value={chargeableWeight}
              onChange={setChargeableWeight}
              placeholder={boxWeight ? `Boxes weigh ${boxWeight.toFixed(2)}` : "Optional"}
            />
          </div>
          <datalist id="gb-carriers">
            {CARRIERS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </fieldset>

        <BoxesEditor idPrefix="gb" boxes={boxes} onChange={setBoxes} minBoxes={0} />

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">Charges</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="gb-amount"
              label="Amount (₹, including GST)"
              inputMode="decimal"
              value={amount}
              onChange={setAmount}
              placeholder="0.00"
            />
            <div className="space-y-1">
              <Label htmlFor="gb-date">Invoice date (optional)</Label>
              <DateField id="gb-date" title="Invoice date" max={new Date().toISOString().slice(0, 10)} value={invoiceDate} onChange={setInvoiceDate} clearable />
            </div>
            <Field
              id="gb-pos"
              label="Place of supply (optional)"
              value={placeOfSupply}
              onChange={setPlaceOfSupply}
              placeholder="Blank for an intra-state supply"
            />
          </div>
          <Field
            id="gb-desc"
            label="What is being billed (optional)"
            value={description}
            onChange={setDescription}
            placeholder={`International courier charges${awbNumber.trim() ? `, AWB ${awbNumber.trim()}` : ""}${
              consigneeCountry.trim() ? `, to ${consigneeCountry.trim()}` : ""
            }`}
          />
          <p className="text-xs text-muted-foreground">
            The amount is what the customer pays; the taxable value and GST are worked out from it. The boxes&apos;
            declared value is printed for reference and not billed.
          </p>
        </fieldset>

        {problem && (
          <p role="alert" className="text-sm text-danger">
            {problem}
          </p>
        )}

        <Button onClick={issue} isLoading={isIssuing} disabled={isIssuing}>
          <FilePlus2 className="h-4 w-4" aria-hidden />
          Issue GST invoice
        </Button>
      </CardContent>
    </Card>
  );
}
