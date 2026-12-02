"use client";

import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import type {
  CustomInvoiceBillToDto,
  CustomInvoiceShipmentDto,
  CustomerDto,
  InvoiceDto,
  InvoiceScheduleColumnKey,
} from "@nationwide/shared-types";
import { CUSTOMS_INVOICE_DEFAULT_TERMS } from "@nationwide/shared-types";
import { ApiError, apiClient, errorMessage } from "@/lib/api-client";
import { downloadBlob } from "@/lib/utils/download-blob";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { DateField } from "@/components/ui/date-field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useToast } from "@/components/ui/toast";
import { CustomerPicker } from "@/components/customers/customer-picker";
import { PanelControls, type PanelState } from "@/components/invoices/panel-controls";
import {
  ALL_SCHEDULE_COLUMNS,
  CustomInvoiceLines,
  customInvoiceLinesTotal,
  emptyCustomInvoiceLine,
  rupees,
  toCustomInvoiceLine,
  type CustomInvoiceLineForm,
} from "@/components/invoices/custom-invoice-lines";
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

/**
 * The documents a consignee is identified by, as each prints on the invoice. GSTIN first: an
 * Indian business receiving goods is the common case, and the one the tax invoice is checked on.
 * The rest cover a person (PAN, Aadhaar, passport) and a business abroad (VAT, EORI, tax ID).
 */
const CONSIGNEE_DOCUMENTS = [
  { value: "GSTIN", label: "GSTIN" },
  { value: "PAN NO.", label: "PAN" },
  { value: "IEC NO.", label: "IEC" },
  { value: "AADHAAR NO.", label: "Aadhaar" },
  { value: "PASSPORT NO.", label: "Passport" },
  { value: "VAT NO.", label: "VAT number" },
  { value: "EORI NO.", label: "EORI" },
  { value: "TAX ID", label: "Tax ID" },
] as const;

const GSTIN_SHAPE = /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/i;

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  className,
  inputMode,
  list,
  type,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  inputMode?: "decimal" | "numeric" | "tel" | "email";
  list?: string;
  type?: string;
}) {
  return (
    <div className={`space-y-1 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        inputMode={inputMode}
        placeholder={placeholder}
        list={list}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

type InvoiceTemplate = "STANDARD" | "FREIGHT_BILL";

/** The columns a freight bill starts with: the ones the uploaded bill carries. */
const FREIGHT_BILL_COLUMNS: InvoiceScheduleColumnKey[] = [
  "awb",
  "date",
  "destination",
  "pieces",
  "weight",
  "amount",
  "customsDuty",
  "fsc",
];

// "typed" is the default: the person billed is entered here, so no customer account has to exist.
type BillMode = "account" | "typed";

/**
 * A numbered GST tax invoice built by hand, laid out like the customs invoice: who it is billed
 * to, the consignee, how the shipment travels, its boxes and what is in them, and
 * the amount charged. Every field typed here is printed on the PDF, which downloads on issue.
 */
export function GstInvoiceBuilder({
  customers,
  onIssued,
  panel,
}: {
  customers: CustomerDto[];
  onIssued: () => void;
  /** Collapse and enlarge, when the page offers them. */
  panel?: PanelState;
}) {
  const { showToast } = useToast();
  const [isIssuing, setIsIssuing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const [billMode, setBillMode] = useState<BillMode>("typed");
  const [customerId, setCustomerId] = useState("");
  const [billName, setBillName] = useState("");
  const [billLegalName, setBillLegalName] = useState("");
  const [billPhone, setBillPhone] = useState("");
  const [billAddress, setBillAddress] = useState("");
  const [billEmail, setBillEmail] = useState("");
  const [billGstin, setBillGstin] = useState("");

  const [consigneeName, setConsigneeName] = useState("");
  const [consigneeAddress, setConsigneeAddress] = useState("");
  const [consigneeCountry, setConsigneeCountry] = useState("");
  const [consigneePhone, setConsigneePhone] = useState("");
  const [consigneeEmail, setConsigneeEmail] = useState("");
  const [consigneeIdLabel, setConsigneeIdLabel] = useState<string>(CONSIGNEE_DOCUMENTS[0].value);
  const [consigneeIdNumber, setConsigneeIdNumber] = useState("");
  // Blank prints today's date; a past date is for an invoice raised after the fact.
  const [invoiceDate, setInvoiceDate] = useState("");

  const [countryOfOrigin, setCountryOfOrigin] = useState("INDIA");
  const [awbNumber, setAwbNumber] = useState("");
  const [carrier, setCarrier] = useState("");
  const [service, setService] = useState("");
  const [terms, setTerms] = useState(CUSTOMS_INVOICE_DEFAULT_TERMS);
  const [chargeableWeight, setChargeableWeight] = useState("");

  const [boxes, setBoxes] = useState<BoxForm[]>([emptyBox()]);

  // The freight table: a row per AWB, with the columns that print chosen by the checkboxes.
  const [lines, setLines] = useState<CustomInvoiceLineForm[]>([]);
  // The page: the standard tax invoice, or the freight bill (a landscape shipment list with bank
  // details, an invoice period and HSN code).
  const [template, setTemplate] = useState<InvoiceTemplate>("STANDARD");
  const [extraLabels, setExtraLabels] = useState<string[]>([]);
  const [hsnCode, setHsnCode] = useState("");
  const [periodFrom, setPeriodFrom] = useState("");
  const [periodTo, setPeriodTo] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [scheduleColumns, setScheduleColumns] =
    useState<InvoiceScheduleColumnKey[]>(ALL_SCHEDULE_COLUMNS);

  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("");

  const boxWeight = boxesWeight(boxes);

  function chooseTemplate(next: InvoiceTemplate) {
    setTemplate(next);
    if (next === "FREIGHT_BILL") {
      setScheduleColumns(FREIGHT_BILL_COLUMNS);
      // A freight bill is the shipment list, so the table is open from the start.
      if (lines.length === 0) setLines([{ ...emptyCustomInvoiceLine }]);
    } else {
      setScheduleColumns(ALL_SCHEDULE_COLUMNS);
    }
  }

  function validate(): string | null {
    if (billMode === "account" && !customerId)
      return "Pick the customer the invoice is billed to.";
    if (billMode === "typed" && billName.trim().length < 2)
      return "Enter who the invoice is billed to.";
    if (template === "FREIGHT_BILL") {
      if (lines.length === 0) return "Add the shipments to bill in the table.";
    } else {
      if (consigneeName.trim().length < 2) return "Enter the consignee's name.";
      if (consigneeCountry.trim().length < 2)
        return "Enter the consignee's country.";
      if (
        consigneeIdLabel === "GSTIN" &&
        consigneeIdNumber.trim() &&
        !GSTIN_SHAPE.test(consigneeIdNumber.trim())
      )
        return "The consignee's GSTIN should be 15 characters, like 36ABCDE1234F1Z5.";
    }
    if (lines.length > 0) {
      if (!(customInvoiceLinesTotal(lines) > 0))
        return "Enter what each shipment is being charged.";
    } else if (!(num(amount) > 0)) {
      return "Enter the amount charged, including GST.";
    }
    return null;
  }

  function reset() {
    setCustomerId("");
    setBillName("");
    setBillLegalName("");
    setBillPhone("");
    setBillAddress("");
    setBillGstin("");
    setConsigneeEmail("");
    setInvoiceDate("");
    setConsigneeName("");
    setConsigneeAddress("");
    setConsigneeCountry("");
    setConsigneePhone("");
    setConsigneeIdLabel(CONSIGNEE_DOCUMENTS[0].value);
    setConsigneeIdNumber("");
    setAwbNumber("");
    setService("");
    setChargeableWeight("");
    setBoxes([emptyBox()]);
    setLines([]);
    setScheduleColumns(ALL_SCHEDULE_COLUMNS);
    setTemplate("STANDARD");
    setExtraLabels([]);
    setHsnCode("");
    setPeriodFrom("");
    setPeriodTo("");
    setBankName("");
    setBankIfsc("");
    setBankAccount("");
    setAmount("");
    setDescription("");
    setPlaceOfSupply("");
  }

  async function issue() {
    const why = validate();
    setProblem(why);
    if (why) return;

    const freight = template === "FREIGHT_BILL";
    const shipment: CustomInvoiceShipmentDto = {
      layout: template,
      hsnCode: freight ? hsnCode.trim() || null : null,
      billingPeriod:
        freight && (periodFrom || periodTo)
          ? { from: periodFrom || null, to: periodTo || null }
          : null,
      bank:
        freight && (bankName.trim() || bankIfsc.trim() || bankAccount.trim())
          ? {
              name: bankName.trim() || null,
              ifsc: bankIfsc.trim().toUpperCase() || null,
              accountNo: bankAccount.trim() || null,
            }
          : null,
      extraColumns: extraLabels.length > 0 ? extraLabels : null,
      // A freight bill prints no consignee, so none is sent.
      consignee: freight
        ? null
        : {
            name: consigneeName.trim(),
            address: consigneeAddress.trim() || null,
            country: consigneeCountry.trim(),
            phone: consigneePhone.trim() || null,
            email: consigneeEmail.trim() || null,
            // Only with a number: a document type on its own prints nothing.
            idLabel: consigneeIdNumber.trim() ? consigneeIdLabel : null,
            idNumber: consigneeIdNumber.trim().toUpperCase() || null,
          },
      countryOfOrigin: countryOfOrigin.trim() || null,
      awbNumber: awbNumber.trim() || null,
      carrier: carrier.trim() || null,
      service: service.trim() || null,
      terms: terms.trim() || null,
      chargeableWeightKg: chargeableWeight.trim()
        ? num(chargeableWeight)
        : null,
      // Sent whenever it is not "all of them in the usual order": a column switched off or moved.
      scheduleColumns:
        lines.length > 0 &&
        scheduleColumns.join() !== ALL_SCHEDULE_COLUMNS.join()
          ? scheduleColumns
          : null,
    };
    const billTo: CustomInvoiceBillToDto | undefined =
      billMode === "typed"
        ? {
            name: billName.trim(),
            legalName: billLegalName.trim() || null,
            phone: billPhone.trim() || undefined,
            email: billEmail.trim() || null,
            address: billAddress.trim() || null,
            gstin: billGstin.trim().toUpperCase() || null,
          }
        : undefined;
    const filledBoxes = toBoxesPayload(boxes).filter(
      (b) => b.items.length > 0 || b.weightKg > 0,
    );

    setIsIssuing(true);
    try {
      const invoice = await apiClient.post<InvoiceDto>(
        "/admin/invoices/custom",
        {
          customerId: billMode === "account" ? customerId : undefined,
          billTo,
          shipment,
          // With rows, the server adds them up itself and ignores any total sent.
          grossAmount: lines.length > 0 ? undefined : num(amount),
          lines: lines.length > 0 ? lines.map(toCustomInvoiceLine) : undefined,
          description: description.trim() || undefined,
          boxes: filledBoxes.length ? filledBoxes : undefined,
          placeOfSupplyState: placeOfSupply.trim() || undefined,
          invoiceDate: invoiceDate || undefined,
        },
      );
      showToast({
        variant: "success",
        title: `Issued ${invoice.invoiceNumber}`,
      });
      reset();
      onIssued();
      // The PDF is what the office hands over, so it comes down straight away.
      try {
        const { blob } = await apiClient.getBlob(
          `/admin/invoices/${invoice.id}/pdf`,
        );
        if (blob.size === 0) throw new ApiError(500, "Empty PDF body");
        downloadBlob(blob, `${invoice.invoiceNumber.replace(/\//g, "-")}.pdf`);
      } catch {
        showToast({
          variant: "error",
          title: `${invoice.invoiceNumber} was issued. Download it from the list below.`,
        });
      }
    } catch (err) {
      setProblem(errorMessage(err, "Couldn't issue the invoice."));
    } finally {
      setIsIssuing(false);
    }
  }

  return (
    <Card className="glass-sheen">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-red text-white">
            <FilePlus2 className="h-4 w-4" aria-hidden />
          </div>
          <div className="min-w-0">
            <CardTitle className="text-foreground">
              GST invoice builder
            </CardTitle>
            <p className="mt-0.5 text-xs text-muted-foreground">
              A numbered GST tax invoice: the standard page for one shipment, or
              a freight bill listing many. Every field prints on the PDF.
            </p>
          </div>
        </div>
        {panel && <PanelControls title="GST invoice builder" bodyId="gst-builder-body" {...panel} />}
      </CardHeader>
      <CardContent id="gst-builder-body" hidden={panel?.collapsed} className="space-y-6">
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">
            Invoice template
          </legend>
          <div className="w-fit">
            <SegmentedControl<InvoiceTemplate>
              ariaLabel="Invoice template"
              options={[
                { value: "STANDARD", label: "Standard invoice" },
                {
                  value: "FREIGHT_BILL",
                  label: "Freight bill (shipment list)",
                },
              ]}
              value={template}
              onChange={chooseTemplate}
            />
          </div>
          {template === "FREIGHT_BILL" && (
            <p className="text-xs text-muted-foreground">
              A landscape bill with a row per AWB, the bill-to on the left, the
              invoice period, HSN and SAC codes, bank details and the totals.
              Tick the table columns you want under Charges.
            </p>
          )}
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">
            Billed to
          </legend>
          <div className="w-fit">
            <SegmentedControl<BillMode>
              ariaLabel="Billed to"
              options={[
                { value: "typed", label: "Enter details" },
                { value: "account", label: "Customer account" },
              ]}
              value={billMode}
              onChange={setBillMode}
            />
          </div>
          {billMode === "account" ? (
            <CustomerPicker
              id="gb-customer"
              customers={customers}
              value={customerId}
              onChange={setCustomerId}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                id="gb-bill-name"
                label="Name"
                value={billName}
                onChange={setBillName}
              />
              <Field
                id="gb-bill-legal"
                label="Legal name (optional)"
                value={billLegalName}
                onChange={setBillLegalName}
                placeholder="As registered; printed on the invoice"
              />
              <Field
                id="gb-bill-phone"
                label="Phone (optional)"
                inputMode="tel"
                value={billPhone}
                onChange={setBillPhone}
                placeholder="+91"
              />
              <Field
                id="gb-bill-email"
                label="Email (optional)"
                type="email"
                inputMode="email"
                value={billEmail}
                onChange={setBillEmail}
              />
              <Field
                id="gb-bill-addr"
                label="Address (optional)"
                value={billAddress}
                onChange={setBillAddress}
              />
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

        {template === "STANDARD" && (
          <>
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-foreground">
                Consignee (receiver)
              </legend>
              <Field
                id="gb-ce-name"
                label="Name"
                value={consigneeName}
                onChange={setConsigneeName}
              />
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
                <Field
                  id="gb-ce-country"
                  label="Country"
                  value={consigneeCountry}
                  onChange={setConsigneeCountry}
                />
                <Field
                  id="gb-ce-ph"
                  label="Phone"
                  inputMode="tel"
                  value={consigneePhone}
                  onChange={setConsigneePhone}
                />
                <Field
                  id="gb-ce-em"
                  label="Email (optional)"
                  value={consigneeEmail}
                  onChange={setConsigneeEmail}
                />
                <div className="space-y-1">
                  <Label htmlFor="gb-ce-id">Document (optional)</Label>
                  <div className="flex gap-2">
                    <NativeSelect
                      aria-label="Document type"
                      className="w-32 shrink-0"
                      value={consigneeIdLabel}
                      onChange={(e) => setConsigneeIdLabel(e.target.value)}
                    >
                      {CONSIGNEE_DOCUMENTS.map((doc) => (
                        <option key={doc.value} value={doc.value}>
                          {doc.label}
                        </option>
                      ))}
                    </NativeSelect>
                    <Input
                      id="gb-ce-id"
                      className="min-w-0 flex-1 font-mono uppercase"
                      value={consigneeIdNumber}
                      onChange={(e) => setConsigneeIdNumber(e.target.value)}
                      placeholder={
                        consigneeIdLabel === "GSTIN" ? "36ABCDE1234F1Z5" : "Number"
                      }
                      maxLength={40}
                      autoCapitalize="characters"
                      spellCheck={false}
                    />
                  </div>
                </div>
              </div>
            </fieldset>

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-foreground">
                Shipment
              </legend>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  id="gb-origin"
                  label="Country of origin"
                  value={countryOfOrigin}
                  onChange={setCountryOfOrigin}
                />
                <Field
                  id="gb-awb"
                  label="AWB number (optional)"
                  value={awbNumber}
                  onChange={setAwbNumber}
                />
                <Field
                  id="gb-carrier"
                  label="Carrier (optional)"
                  value={carrier}
                  onChange={setCarrier}
                  list="gb-carriers"
                />
                <Field
                  id="gb-service"
                  label="Service (optional)"
                  value={service}
                  onChange={setService}
                  placeholder="e.g. Express Saver"
                />
                <Field
                  id="gb-terms"
                  label="Terms"
                  value={terms}
                  onChange={setTerms}
                />
                <Field
                  id="gb-chg-wt"
                  label="Chargeable weight, kg"
                  inputMode="decimal"
                  value={chargeableWeight}
                  onChange={setChargeableWeight}
                  placeholder={
                    boxWeight
                      ? `Boxes weigh ${boxWeight.toFixed(2)}`
                      : "Optional"
                  }
                />
              </div>
              <datalist id="gb-carriers">
                {CARRIERS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </fieldset>

            <BoxesEditor
              idPrefix="gb"
              boxes={boxes}
              onChange={setBoxes}
              minBoxes={0}
            />
          </>
        )}

        {template === "FREIGHT_BILL" && (
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-foreground">
              Freight bill details
            </legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                id="gb-hsn"
                label="HSN code (optional)"
                value={hsnCode}
                onChange={setHsnCode}
                placeholder="9968"
              />
              <div className="space-y-1">
                <Label htmlFor="gb-from">Invoice from</Label>
                <DateField
                  id="gb-from"
                  title="Invoice from"
                  value={periodFrom}
                  onChange={setPeriodFrom}
                  clearable
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="gb-to">Invoice to</Label>
                <DateField
                  id="gb-to"
                  title="Invoice to"
                  value={periodTo}
                  onChange={setPeriodTo}
                  clearable
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                id="gb-bank"
                label="Bank name"
                value={bankName}
                onChange={setBankName}
                placeholder="HDFC Bank Ltd"
              />
              <Field
                id="gb-ifsc"
                label="IFSC code"
                value={bankIfsc}
                onChange={setBankIfsc}
              />
              <Field
                id="gb-acct"
                label="Account no."
                value={bankAccount}
                onChange={setBankAccount}
                inputMode="numeric"
              />
            </div>
          </fieldset>
        )}

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">
            Charges
          </legend>
          <div className="space-y-2">
            <span className="block text-xs font-medium text-muted-foreground">
              Shipment table (optional): tick the columns that should print
            </span>
            <CustomInvoiceLines
              rows={lines}
              onChange={setLines}
              columns={scheduleColumns}
              onColumnsChange={setScheduleColumns}
              extraLabels={extraLabels}
              onExtraLabelsChange={setExtraLabels}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {lines.length > 0 ? (
              <div className="space-y-1">
                <Label>Amount (₹, including GST)</Label>
                {/* The table owns the total once it has rows: two places to type the same number is
                    how an invoice ends up disagreeing with its own lines. */}
                <p className="glass-field flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-foreground">
                  {rupees(customInvoiceLinesTotal(lines))}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    from the table
                  </span>
                </p>
              </div>
            ) : (
              <Field
                id="gb-amount"
                label="Amount (₹, including GST)"
                inputMode="decimal"
                value={amount}
                onChange={setAmount}
                placeholder="0.00"
              />
            )}
            <div className="space-y-1">
              <Label htmlFor="gb-date">Invoice date (optional)</Label>
              <DateField
                id="gb-date"
                title="Invoice date"
                max={new Date().toISOString().slice(0, 10)}
                value={invoiceDate}
                onChange={setInvoiceDate}
                clearable
              />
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
            The amount is what the customer pays; the taxable value and GST are
            worked out from it. The boxes&apos; declared value is printed for
            reference and not billed.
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
