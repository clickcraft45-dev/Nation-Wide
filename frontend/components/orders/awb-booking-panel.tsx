"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Copy, Eye, Pencil, Plus, Trash2, TriangleAlert } from "lucide-react";
import {
  AWB_BUSINESS_TYPES,
  AWB_CSB_TYPES,
  AWB_DOCUMENT_TYPES,
  AWB_EXPORT_REASONS,
  AWB_FEDEX_FIELDS,
  AWB_FORMATS,
  AWB_TERMS_OF_INVOICE,
  AWB_UNITS,
  AWB_UPS_FIELDS,
  VOLUMETRIC_DIVISOR,
  type AddressBookDto,
  type ConsigneeSuggestionDto,
  type AwbBookingDto,
  type AwbContentLine,
  type AwbGstDetails,
  type AwbParty,
  type AwbPiece,
  type AwbPreviewDto,
  type AwbProviderDto,
  type AwbSheet,
  type CustomerDto,
  type OrderDto,
  type PickupRequestDto,
  type SavedRecipientDto,
} from "@nationwide/shared-types";
import { apiClient, ApiError, errorMessage } from "@/lib/api-client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import { useFormDraft } from "@/lib/drafts";
import { cn } from "@/lib/utils/cn";
import { focusField } from "@/lib/utils/focus-first-invalid";
import { AwbBookingsList } from "@/components/orders/awb-bookings-list";
import {
  CustomerLookup,
  LookupButton,
  ORIGIN_SUGGESTIONS,
  PRODUCT_SUGGESTIONS,
  RecipientLookup,
  VENDOR_SUGGESTIONS,
  useAwbSuggestions,
} from "@/components/orders/awb-lookups";
import { missingFields, pieceCountOf, readDefaults, saveDefaults, sheetFromOrder, weightsOf } from "@/components/orders/awb-sheet";
import { SuggestionList } from "@/components/ui/suggestion-list";

/*
 * The AWB entry sheet, laid out like the Xpresion AWB Entry screen staff already use: account,
 * shipper, consignee and services up top; pieces, proforma and charges in sections that open
 * below, each with an entry row that "+ Add"s into a table; shipment details last. Filled in from
 * the order and what the partner took down at pickup, and editable throughout.
 *
 * "Preview" shows exactly what booking would send and sends nothing. "Save" books a real AWB with
 * the chosen provider after a confirmation, and only once its API login is set on the server.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : (0).toFixed(d));

// ---------------------------------------------------------------------------------------------
// Field primitives: a box with its label on the top border, as on the Xpresion screen.

function Boxed({
  id,
  label,
  required,
  invalid,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  invalid?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative min-w-0 rounded-lg border bg-background px-3 pb-1 pt-2.5 focus-within:ring-2 focus-within:ring-ring",
        invalid ? "border-danger" : "border-border",
        className,
      )}
    >
      <label
        htmlFor={id}
        className="absolute -top-2.5 left-2 max-w-[calc(100%-1rem)] truncate whitespace-nowrap bg-card px-1 text-xs font-medium text-foreground"
      >
        {label}
        {required && (
          <span className="text-danger" aria-hidden>
            {" "}
            *
          </span>
        )}
      </label>
      {children}
    </div>
  );
}

const CONTROL =
  "block h-8 w-full min-w-0 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground read-only:cursor-default read-only:text-muted-foreground";

interface TextProps {
  id: string;
  label: string;
  value: string;
  onChange?: (v: string) => void;
  required?: boolean;
  invalid?: boolean;
  className?: string;
  inputMode?: "numeric" | "decimal" | "tel" | "email";
  mono?: boolean;
  right?: boolean;
  type?: "text" | "date";
  placeholder?: string;
  list?: string;
  readOnly?: boolean;
  onEnter?: () => void;
}

function TextBox(p: TextProps) {
  return (
    <Boxed id={p.id} label={p.label} required={p.required} invalid={p.invalid} className={p.className}>
      <input
        id={p.id}
        type={p.type ?? (p.inputMode === "email" ? "email" : "text")}
        value={p.value}
        onChange={(e) => p.onChange?.(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && p.onEnter) {
            e.preventDefault();
            p.onEnter();
          }
        }}
        readOnly={p.readOnly}
        tabIndex={p.readOnly ? -1 : undefined}
        inputMode={p.inputMode}
        list={p.list}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={p.invalid || undefined}
        aria-required={p.required || undefined}
        placeholder={p.placeholder}
        className={cn(CONTROL, p.mono && "font-mono", p.right && "text-right tabular-nums")}
      />
    </Boxed>
  );
}

function SelectBox({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly (string | [string, string])[];
  placeholder?: string;
  className?: string;
}) {
  const opts = options.map((o) => (Array.isArray(o) ? o : [o, o])) as [string, string][];
  // A value the list does not know (typed in elsewhere) stays selectable.
  const all = value && !opts.some(([v]) => v === value) ? [[value, value] as [string, string], ...opts] : opts;
  return (
    <Boxed id={id} label={label} className={className}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={cn(CONTROL, "cursor-pointer bg-background")}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {all.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Boxed>
  );
}

function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-border px-3 text-sm text-foreground hover:bg-muted/50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-foreground" />
      {label}
    </label>
  );
}

/** Yes / No as two joined buttons, like Xpresion's GST Invoice switch. */
function YesNo({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border px-3">
      <span className="min-w-0 truncate text-sm text-muted-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex shrink-0 overflow-hidden rounded-md border border-border">
        {([true, false] as const).map((v) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={cn(
              "min-h-8 px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              value === v ? "bg-foreground text-background" : "bg-background text-foreground hover:bg-muted",
            )}
          >
            {v ? "Yes" : "No"}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A titled group with its title as a dark pill on the border, as on the Xpresion screen. */
function Group({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("relative min-w-0 rounded-xl border border-border bg-card px-4 pb-4 pt-7", className)}>
      <h3 className="absolute -top-3 left-3 rounded-full bg-foreground px-3 py-1 text-xs font-semibold text-background">{title}</h3>
      {children}
    </section>
  );
}

/** "Click here to enter … details": a bar that opens its section. */
function Fold({
  id,
  title,
  open,
  onToggle,
  invalid,
  summary,
  children,
}: {
  id: string;
  title: string;
  open: boolean;
  onToggle: () => void;
  invalid?: boolean;
  summary?: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={`${id}-body`}
        className={cn(
          "flex min-h-11 w-full items-center justify-between gap-3 bg-muted px-4 text-left text-sm font-medium hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          invalid ? "text-danger" : "text-foreground",
        )}
      >
        <span>
          Click here to enter {title}
          {summary && <span className="ml-2 font-normal text-muted-foreground">{summary}</span>}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id={`${id}-body`} className="space-y-5 bg-card p-4">
          {children}
        </div>
      )}
    </section>
  );
}

/** A table with the dark header row of the Xpresion screen. */
function Grid({ head, children, empty }: { head: string[]; children: ReactNode; empty: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[44rem] text-left text-sm">
        <thead>
          <tr className="bg-foreground text-background">
            {head.map((h) => (
              <th key={h} scope="col" className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border tabular-nums">
          {empty ? (
            <tr>
              <td colSpan={head.length} className="px-3 py-4 text-center text-muted-foreground">
                Nothing added yet.
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

function RowActions({ what, onEdit, onDelete }: { what: string; onEdit: () => void; onDelete: () => void }) {
  const cls =
    "inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <td className="whitespace-nowrap px-2 py-1">
      <button type="button" aria-label={`Edit ${what}`} onClick={onEdit} className={cn(cls, "hover:text-foreground")}>
        <Pencil className="h-4 w-4" aria-hidden />
      </button>
      <button type="button" aria-label={`Delete ${what}`} onClick={onDelete} className={cn(cls, "hover:text-danger")}>
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </td>
  );
}

function AddButton({ onClick, editing }: { onClick: () => void; editing: boolean }) {
  return (
    <Button type="button" size="sm" onClick={onClick} className="min-h-11 self-end">
      <Plus className="h-4 w-4" aria-hidden /> {editing ? "Update" : "Add"}
    </Button>
  );
}

// ---------------------------------------------------------------------------------------------

type Unit = "CM" | "INCH" | "M";
type WeightUnit = "KG" | "LB";
const CM_PER_UNIT: Record<Unit, number> = { CM: 1, INCH: 2.54, M: 100 };
const KG_PER_LB = 0.45359237;
const emptyPieceDraft = {
  unit: "CM" as Unit,
  weightUnit: "KG" as WeightUnit,
  weightKg: "",
  count: "1",
  length: "",
  width: "",
  height: "",
};
const emptyLineDraft: AwbContentLine = { box: "1", description: "", hsCode: "", quantity: "1", unit: "PCS", rate: "", weightKg: "", igstPercent: "0" };

export function AwbBookingPanel({
  order,
  customer,
  pickup,
  providers,
  providerCode,
  vendorName,
  title = "AWB entry",
  onCancel,
  onBooked,
}: {
  /** Null for an AWB that is not for an order here: the sheet starts empty. */
  order: OrderDto | null;
  customer: CustomerDto | null;
  pickup: PickupRequestDto | null;
  providers: AwbProviderDto[];
  /** Start on this provider (the AWB page's tab). */
  providerCode?: string;
  /** The sub-provider picked on the order page (UPS, DHL…), over the one the rate suggests. */
  vendorName?: string;
  title?: string;
  /** Leave the sheet (back to the list). Without it, Cancel discards the edits. */
  onCancel?: () => void;
  /** After a successful booking, e.g. back to the order the AWB now sits on. */
  onBooked?: (booking: AwbBookingDto) => void;
}) {
  const { showToast } = useToast();
  const suggestions = useAwbSuggestions();
  const startCode = providerCode ?? providers[0]?.code ?? "";
  const fresh = useMemo(
    () => (code: string) => {
      const sheet = sheetFromOrder(order, customer, pickup, code, readDefaults(code));
      if (!vendorName || vendorName === sheet.vendorName) return sheet;
      // A different carrier than quoted: the quoted service name would be wrong for it.
      return { ...sheet, vendorName, serviceName: "" };
    },
    [order, customer, pickup, vendorName],
  );
  const [sheet, setSheet] = useState<AwbSheet>(() => fresh(startCode));
  const [mode, setMode] = useState<"AWB" | "KYC">("AWB");
  const [open, setOpen] = useState({ pieces: true, performa: true, charges: false, buyer: false, carrier: false, moreGst: false });
  const [tried, setTried] = useState(false);
  const [preview, setPreview] = useState<AwbPreviewDto | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [bookings, setBookings] = useState<AwbBookingDto[]>([]);
  const [lookup, setLookup] = useState<"shipper" | "consignee" | null>(null);
  const [shipperCustomerId, setShipperCustomerId] = useState<string | null>(order?.customerId ?? null);
  const [pieceDraft, setPieceDraft] = useState(emptyPieceDraft);
  const [pieceEdit, setPieceEdit] = useState<number | null>(null);
  const [lineDraft, setLineDraft] = useState<AwbContentLine>(emptyLineDraft);
  const [lineEdit, setLineEdit] = useState<number | null>(null);
  const [draftError, setDraftError] = useState<{ pieces?: string; lines?: string }>({});
  const ids = {
    origins: useId(),
    countries: useId(),
    products: useId(),
    vendors: useId(),
    services: useId(),
    catalog: useId(),
  };

  const { clear } = useFormDraft<AwbSheet>(`awb-sheet:${order?.id ?? `blank:${startCode}`}`, sheet, (saved) =>
    setSheet({ ...fresh(saved.providerCode || startCode), ...saved }),
  );

  // This order's earlier bookings: a booked AWB is the first thing to see before booking again.
  useEffect(() => {
    if (!order) return;
    let cancelled = false;
    apiClient
      .get<AwbBookingDto[]>(`/admin/awb/bookings?orderId=${order.id}`)
      .then((list) => {
        if (!cancelled) setBookings(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [order]);

  const provider = providers.find((p) => p.code === sheet.providerCode);
  const missing = tried ? missingFields(sheet) : [];
  const bad = (id: string) => missing.some((m) => m.id === id);
  const weights = weightsOf(sheet.pieces);
  const totalPieces = sheet.pieces.reduce((n, p) => n + pieceCountOf(p), 0);
  const booked = bookings.find((b) => b.status === "SUCCESS" && b.providerCode === sheet.providerCode);
  const lineTotals = sheet.contents.reduce(
    (t, c) => {
      const amount = (Number(c.quantity) || 0) * (Number(c.rate) || 0);
      return {
        quantity: t.quantity + (Number(c.quantity) || 0),
        weight: t.weight + (Number(c.weightKg) || 0),
        amount: t.amount + amount,
        igst: t.igst + (amount * (Number(c.igstPercent) || 0)) / 100,
      };
    },
    { quantity: 0, weight: 0, amount: 0, igst: 0 },
  );
  const chargeTotal =
    (Number(sheet.charges.freight) || 0) +
    (Number(sheet.charges.other) || 0) +
    (Number(sheet.charges.insurance) || 0) -
    (Number(sheet.charges.discount) || 0);
  const vendorUpper = sheet.vendorName.toUpperCase();
  const carrierFields = vendorUpper.includes("FEDEX") ? "FEDEX" : vendorUpper.includes("UPS") ? "UPS" : null;

  const update = (fn: (s: AwbSheet) => AwbSheet) => {
    setBookError(null);
    setDuplicate(null);
    setSheet(fn);
  };
  const set = <K extends keyof AwbSheet>(key: K, v: AwbSheet[K]) => update((s) => ({ ...s, [key]: v }));
  const setParty = (party: "shipper" | "consignee" | "buyer", key: keyof AwbParty, v: string) =>
    update((s) => ({ ...s, [party]: { ...s[party], [key]: v } }));
  const setGst = (key: keyof AwbGstDetails, v: string) => update((s) => ({ ...s, gst: { ...s.gst, [key]: v } }));
  const toggle = (k: keyof typeof open) => setOpen((o) => ({ ...o, [k]: !o[k] }));

  function switchProvider(code: string) {
    // Provider-wide fields (company code, GST block) come from that provider's saved defaults.
    const d = readDefaults(code);
    update((s) => ({
      ...s,
      providerCode: code,
      companyCode: d.companyCode || s.companyCode,
      csbType: d.csbType || s.csbType,
      exportReason: d.exportReason || s.exportReason,
      gst: { ...s.gst, ...Object.fromEntries(Object.entries(d.gst).filter(([, v]) => v)) },
    }));
  }

  // --- lookups -------------------------------------------------------------------------------

  function pickShipper(c: CustomerDto, book: AddressBookDto | null) {
    setShipperCustomerId(c.id);
    const last = book?.lastPickup;
    update((s) => ({
      ...s,
      shipper: {
        ...s.shipper,
        name: c.name,
        contact: last?.contactName ?? c.name,
        telephone: last?.contactPhone ?? c.phone,
        mobile: c.phone,
        email: c.email ?? "",
        address1: last?.addressLine1 ?? c.address ?? s.shipper.address1,
        address2: last?.addressLine2 ?? "",
        city: last?.city ?? s.shipper.city,
        state: last?.state ?? s.shipper.state,
        pincode: last?.postalCode ?? s.shipper.pincode,
      },
    }));
  }

  /** Customers matching what is typed as the shipper's name, phone or email. */
  async function searchShippers(q: string): Promise<CustomerDto[]> {
    const params = new URLSearchParams({ page: "1", pageSize: "20", search: q });
    return apiClient.get<CustomerDto[]>(`/customers?${params.toString()}`);
  }

  async function pickShipperFromSuggestion(c: CustomerDto) {
    const book = await apiClient.get<AddressBookDto>(`/customers/${c.id}/address-book`).catch(() => null);
    pickShipper(c, book);
  }

  /** Every consignee shipped to before matching the name, phone or PIN; this shipper's first. */
  async function searchConsignees(q: string): Promise<ConsigneeSuggestionDto[]> {
    const found = await apiClient.get<ConsigneeSuggestionDto[]>(`/admin/consignees?q=${encodeURIComponent(q)}`);
    return shipperCustomerId
      ? [...found.filter((r) => r.customerId === shipperCustomerId), ...found.filter((r) => r.customerId !== shipperCustomerId)]
      : found;
  }

  function pickConsignee(r: SavedRecipientDto) {
    const code = r.country.length === 2 ? r.country.toUpperCase() : (suggestions.countries.find((c) => c.name.toLowerCase() === r.country.toLowerCase())?.code ?? "");
    update((s) => ({
      ...s,
      destinationName: code || s.destinationName,
      consignee: {
        ...s.consignee,
        name: r.name,
        contact: r.name,
        telephone: r.phone,
        mobile: r.phone,
        address1: r.addressLine1,
        address2: r.addressLine2 ?? "",
        city: r.city,
        state: r.state,
        pincode: r.postalCode,
        country: code || r.country,
      },
    }));
  }

  /** A destination code picked or typed: the consignee's country follows. */
  function setDestination(raw: string) {
    const v = raw.toUpperCase();
    const country = suggestions.countries.find((c) => c.code.toUpperCase() === v);
    update((s) => ({ ...s, destinationName: v, consignee: country ? { ...s.consignee, country: country.name.toUpperCase() } : s.consignee }));
  }

  // --- pieces --------------------------------------------------------------------------------

  const draftCm = (v: string) => {
    const n = Number(v);
    if (!v.trim() || !Number.isFinite(n)) return "";
    return String(round2(n * CM_PER_UNIT[pieceDraft.unit]));
  };
  /** The piece weight as typed, in kg whatever unit it was typed in. */
  const draftKg = () => {
    const n = Number(pieceDraft.weightKg);
    if (!pieceDraft.weightKg.trim() || !Number.isFinite(n)) return 0;
    return pieceDraft.weightUnit === "LB" ? Math.round(n * KG_PER_LB * 1000) / 1000 : n;
  };
  const draftVol =
    (Number(draftCm(pieceDraft.length)) * Number(draftCm(pieceDraft.width)) * Number(draftCm(pieceDraft.height))) / VOLUMETRIC_DIVISOR || 0;
  const draftCount = Math.max(1, Math.floor(Number(pieceDraft.count) || 1));
  const draftCharge = Math.max(draftKg() * draftCount, draftVol * draftCount);

  function addPiece() {
    if (!(draftKg() > 0)) {
      setDraftError((e) => ({ ...e, pieces: "Enter the actual weight of one piece." }));
      focusField("awb-piece-weight");
      return;
    }
    const piece: AwbPiece = {
      count: String(draftCount),
      weightKg: String(draftKg()),
      lengthCm: draftCm(pieceDraft.length),
      widthCm: draftCm(pieceDraft.width),
      heightCm: draftCm(pieceDraft.height),
    };
    set("pieces", pieceEdit === null ? [...sheet.pieces, piece] : sheet.pieces.map((p, i) => (i === pieceEdit ? piece : p)));
    setPieceDraft({ ...emptyPieceDraft, unit: pieceDraft.unit, weightUnit: pieceDraft.weightUnit });
    setPieceEdit(null);
    setDraftError((e) => ({ ...e, pieces: undefined }));
    focusField("awb-piece-weight");
  }

  function editPiece(i: number) {
    const p = sheet.pieces[i];
    setPieceDraft({ unit: "CM", weightUnit: "KG", weightKg: p.weightKg, count: p.count ?? "1", length: p.lengthCm, width: p.widthCm, height: p.heightCm });
    setPieceEdit(i);
    focusField("awb-piece-weight");
  }

  // --- proforma ------------------------------------------------------------------------------

  /** Typing an item the catalogue knows fills its HSN code and usual rate. */
  function setLineDescription(v: string) {
    const known = suggestions.catalog.find((c) => c.name.toLowerCase() === v.trim().toLowerCase());
    setLineDraft((d) => ({
      ...d,
      description: v,
      ...(known
        ? {
            hsCode: d.hsCode || known.hsCode || "",
            rate: d.rate || (known.defaultUnitValue ? String(known.defaultUnitValue) : ""),
          }
        : {}),
    }));
  }

  function addLine() {
    const problem = !lineDraft.description.trim()
      ? ["awb-line-description", "Describe the item."]
      : !(Number(lineDraft.quantity) >= 1)
        ? ["awb-line-qty", "Quantity must be at least 1."]
        : !(Number(lineDraft.rate) > 0)
          ? ["awb-line-rate", "Enter its rate."]
          : null;
    if (problem) {
      setDraftError((e) => ({ ...e, lines: problem[1] }));
      focusField(problem[0]);
      return;
    }
    const line = { ...lineDraft, description: lineDraft.description.trim() };
    set("contents", lineEdit === null ? [...sheet.contents, line] : sheet.contents.map((c, i) => (i === lineEdit ? line : c)));
    setLineDraft({ ...emptyLineDraft, box: lineDraft.box, unit: lineDraft.unit });
    setLineEdit(null);
    setDraftError((e) => ({ ...e, lines: undefined }));
    focusField("awb-line-description");
  }

  function editLine(i: number) {
    setLineDraft(sheet.contents[i]);
    setLineEdit(i);
    focusField("awb-line-description");
  }

  // --- actions -------------------------------------------------------------------------------

  function discard() {
    clear();
    setSheet(fresh(sheet.providerCode));
    setTried(false);
    setBookError(null);
    setPieceDraft(emptyPieceDraft);
    setLineDraft(emptyLineDraft);
    setPieceEdit(null);
    setLineEdit(null);
  }

  /** True when the sheet is complete; otherwise opens the right section and goes to the gap. */
  function check(): boolean {
    setTried(true);
    const gaps = missingFields(sheet);
    if (gaps.length === 0) return true;
    setMode("AWB");
    const first = gaps[0].id;
    if (first === "awb-pieces") setOpen((o) => ({ ...o, pieces: true }));
    if (first === "awb-contents") setOpen((o) => ({ ...o, performa: true }));
    focusField(first === "awb-pieces" ? "awb-piece-weight" : first === "awb-contents" ? "awb-line-description" : first);
    return false;
  }

  async function showPreview() {
    setPreviewing(true);
    try {
      setPreview(await apiClient.post<AwbPreviewDto>("/admin/awb/preview", sheet));
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't build the request.") });
    } finally {
      setPreviewing(false);
    }
  }

  async function book(force = false) {
    setBookError(null);
    setDuplicate(null);
    try {
      const result = await apiClient.post<AwbBookingDto>(`/admin/awb/book${force ? "?force=true" : ""}`, sheet);
      saveDefaults(sheet);
      setBookings((list) => [result, ...list]);
      if (result.status === "SUCCESS") {
        clear();
        showToast({ variant: "success", title: `AWB ${result.awbNo} booked with ${result.providerName}` });
        onBooked?.(result);
      } else {
        setBookError(result.message ?? "The provider did not book it.");
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setDuplicate(errorMessage(err, "Already booked."));
      else setBookError(errorMessage(err, "Couldn't book the AWB. Nothing was sent."));
    }
  }

  // --- sections ------------------------------------------------------------------------------

  function party(which: "shipper" | "consignee" | "buyer") {
    const p = sheet[which];
    const id = (k: keyof AwbParty) => `awb-${which}-${k}`;
    const req = which !== "buyer";
    const text = (k: keyof AwbParty, label: string, o: Partial<TextProps> = {}) => (
      <TextBox id={id(k)} label={label} value={p[k]} onChange={(v) => setParty(which, k, v)} invalid={bad(id(k))} {...o} />
    );
    return (
      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
        {which !== "buyer" && (
          <div className="col-span-2 flex items-end gap-2">
            <TextBox
              id={which === "shipper" ? "awb-origin" : "awb-destination"}
              label={which === "shipper" ? "Origin" : "Destination"}
              required
              mono
              invalid={bad(which === "shipper" ? "awb-origin" : "awb-destination")}
              list={which === "shipper" ? ids.origins : ids.countries}
              placeholder={which === "shipper" ? "HYD" : "US"}
              className="flex-1"
              value={which === "shipper" ? sheet.originName : sheet.destinationName}
              onChange={(v) => (which === "shipper" ? set("originName", v.toUpperCase()) : setDestination(v))}
            />
            <TextBox
              id={`awb-${which}-place-name`}
              label={which === "shipper" ? "Origin name" : "Country"}
              readOnly
              className="flex-1"
              value={
                which === "shipper"
                  ? (ORIGIN_SUGGESTIONS.find(([c]) => c === sheet.originName)?.[1] ?? "")
                  : (suggestions.countries.find((c) => c.code.toUpperCase() === sheet.destinationName)?.name.toUpperCase() ?? "")
              }
            />
          </div>
        )}
        <div className="col-span-2 flex items-end gap-2">
          {text("name", "Company name", { required: req, className: "flex-1" })}
          {/* Typing a name, phone or PIN offers saved records, one per line; picking fills them in. */}
          {which === "shipper" && (
            <SuggestionList<CustomerDto>
              inputId={id("name")}
              query={p.name}
              search={searchShippers}
              cells={(c) => [c.name, c.phone, c.email, c.address]}
              getKey={(c) => c.id}
              onPick={(c) => void pickShipperFromSuggestion(c)}
            />
          )}
          {which === "consignee" && (
            <SuggestionList<ConsigneeSuggestionDto>
              inputId={id("name")}
              query={p.name}
              search={searchConsignees}
              cells={(r) => [r.name, r.postalCode, r.country, r.phone, r.city, r.state, r.addressLine1]}
              onPick={pickConsignee}
            />
          )}
          {which !== "buyer" && (
            <LookupButton label={which === "shipper" ? "Find the shipper among customers" : "Find the consignee among saved recipients"} onClick={() => setLookup(which)} />
          )}
        </div>
        {text("contact", "Contact name")}
        {text("address1", "Address 1", { required: req })}
        {text("address2", "Address 2", { className: "col-span-2" })}
        {text("pincode", "Pincode", { required: req })}
        {text("city", "City", { required: req })}
        {text("state", "State")}
        {text("telephone", "Telephone", { inputMode: "tel", required: which === "consignee" })}
        {text("mobile", "Mobile no.", { inputMode: "tel", required: which === "shipper" })}
        {text("email", "E-mail", { inputMode: "email" })}
        {text("country", "Country")}
        {text("iecNo", "IEC no.", { mono: true })}
        {which !== "buyer" && (
          <>
            <SelectBox id={id("documentType")} label="Document type" value={p.documentType} onChange={(v) => setParty(which, "documentType", v)} options={AWB_DOCUMENT_TYPES} placeholder="Select" />
            {text("documentNo", "Document no.", { mono: true })}
          </>
        )}
      </div>
    );
  }

  const gstField = (k: keyof AwbGstDetails, label: string, o: Partial<TextProps> = {}) => (
    <TextBox key={k} id={`awb-gst-${k}`} label={label} value={sheet.gst[k]} onChange={(v) => setGst(k, v)} {...o} />
  );

  const awbMode = (
    <>
      <Group title="Account details">
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
          <TextBox id="awb-book-date" label="Book date" readOnly value={new Intl.DateTimeFormat("en-IN").format(new Date())} />
          <TextBox id="awb-account" label="Account" readOnly value={provider ? `${provider.name}${provider.userId ? ` · ${provider.userId}` : ""}` : ""} />
          <TextBox id="awb-company" label="Company code" mono value={sheet.companyCode} onChange={(v) => set("companyCode", v)} />
          <TextBox id="awb-cod" label="COD amount" inputMode="decimal" right value={sheet.codAmount} onChange={(v) => set("codAmount", v)} />
        </div>
      </Group>

      <div className="grid gap-7 @3xl:grid-cols-2 @6xl:grid-cols-3">
        <Group title="Shipper details">{party("shipper")}</Group>
        <Group title="Consignee details">{party("consignee")}</Group>
        <Group title="Services details" className="@3xl:col-span-2 @6xl:col-span-1">
          <div className="grid grid-cols-2 gap-x-3 gap-y-4">
            <TextBox id="awb-product" label="Product" required invalid={bad("awb-product")} mono list={ids.products} value={sheet.productCode} onChange={(v) => set("productCode", v.toUpperCase())} />
            <SelectBox id="awb-dox" label="DOX / SPX" value={sheet.doxSpx} onChange={(v) => set("doxSpx", v as AwbSheet["doxSpx"])} options={["SPX", "DOX"]} />
            <TextBox id="awb-vendor" label="Vendor" required invalid={bad("awb-vendor")} list={ids.vendors} value={sheet.vendorName} onChange={(v) => set("vendorName", v.toUpperCase())} />
            <TextBox id="awb-service" label="Service" required invalid={bad("awb-service")} list={ids.services} value={sheet.serviceName} onChange={(v) => set("serviceName", v.toUpperCase())} />
            <TextBox id="awb-value" label="Shipment value" required invalid={bad("awb-value")} inputMode="decimal" right value={sheet.shipmentValue} onChange={(v) => set("shipmentValue", v)} />
            <SelectBox id="awb-currency" label="Currency" value={sheet.currency} onChange={(v) => set("currency", v)} options={["INR", "USD", "EUR", "GBP", "AED"]} />
            <TextBox id="awb-pieces-count" label="Pieces" readOnly right value={String(totalPieces)} />
            <TextBox id="awb-actual" label="Actual weight (kgs)" readOnly right value={fmt(weights.actual, 3)} />
            <TextBox id="awb-volumetric" label="Volumetric weight" readOnly right value={fmt(weights.volumetric, 3)} />
            <TextBox id="awb-charge" label="Charge weight" readOnly right value={fmt(weights.chargeable, 3)} />
            <Tick label="Commercial" checked={sheet.isCommercial} onChange={(v) => set("isCommercial", v)} />
            <Tick label="Medical charges" checked={sheet.isMedical} onChange={(v) => set("isMedical", v)} />
          </div>
          {lineTotals.amount > 0 && Math.abs(lineTotals.amount - Number(sheet.shipmentValue)) > 0.5 && (
            <p className="mt-3 flex items-center justify-between gap-2 text-xs text-warning">
              The proforma adds up to ₹{round2(lineTotals.amount).toLocaleString("en-IN")}.
              <button type="button" className="font-medium underline underline-offset-2" onClick={() => set("shipmentValue", String(round2(lineTotals.amount)))}>
                Use it
              </button>
            </p>
          )}
        </Group>
      </div>

      <Fold
        id="awb-fold-pieces"
        title="Pieces details"
        open={open.pieces}
        onToggle={() => toggle("pieces")}
        invalid={bad("awb-pieces")}
        summary={`${totalPieces} ${totalPieces === 1 ? "piece" : "pieces"}`}
      >
        <div id="awb-pieces" className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4 @5xl:grid-cols-[9rem_5.5rem_repeat(5,minmax(0,1fr))_5.5rem_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <SelectBox id="awb-piece-unit" label="Measurement unit" value={pieceDraft.unit} onChange={(v) => setPieceDraft((d) => ({ ...d, unit: v as Unit }))} options={[["CM", "Centimeter"], ["INCH", "Inch"], ["M", "Metre"]]} />
          <SelectBox id="awb-piece-weight-unit" label="Weight in" value={pieceDraft.weightUnit} onChange={(v) => setPieceDraft((d) => ({ ...d, weightUnit: v as WeightUnit }))} options={[["KG", "Kgs"], ["LB", "Lbs"]]} />
          <TextBox id="awb-piece-weight" label="Actl weight/PCS" inputMode="decimal" right invalid={Boolean(draftError.pieces)} value={pieceDraft.weightKg} onChange={(v) => setPieceDraft((d) => ({ ...d, weightKg: v }))} onEnter={addPiece} />
          <TextBox id="awb-piece-count" label="No. of pieces" inputMode="numeric" right value={pieceDraft.count} onChange={(v) => setPieceDraft((d) => ({ ...d, count: v }))} onEnter={addPiece} />
          <TextBox id="awb-piece-length" label="Length" inputMode="decimal" right value={pieceDraft.length} onChange={(v) => setPieceDraft((d) => ({ ...d, length: v }))} onEnter={addPiece} />
          <TextBox id="awb-piece-width" label="Width" inputMode="decimal" right value={pieceDraft.width} onChange={(v) => setPieceDraft((d) => ({ ...d, width: v }))} onEnter={addPiece} />
          <TextBox id="awb-piece-height" label="Height" inputMode="decimal" right value={pieceDraft.height} onChange={(v) => setPieceDraft((d) => ({ ...d, height: v }))} onEnter={addPiece} />
          <TextBox id="awb-piece-division" label="Division" readOnly right value={String(VOLUMETRIC_DIVISOR)} />
          <TextBox id="awb-piece-vol" label="Vol weight" readOnly right value={fmt(draftVol * draftCount, 3)} />
          <TextBox id="awb-piece-charge" label="Chrg weight" readOnly right value={fmt(draftCharge, 3)} />
          <AddButton onClick={addPiece} editing={pieceEdit !== null} />
        </div>
        {draftError.pieces && <FieldError>{draftError.pieces}</FieldError>}
        {bad("awb-pieces") && !draftError.pieces && <FieldError>Add every piece with its weight.</FieldError>}
        <Grid head={["#", "Actl weight/PCS", "Pieces", "Length", "Breadth", "Height", "Volumetric weight", "Charge weight", "Action"]} empty={sheet.pieces.length === 0}>
          {sheet.pieces.map((p, i) => {
            const count = pieceCountOf(p);
            const vol = ((Number(p.lengthCm) * Number(p.widthCm) * Number(p.heightCm)) / VOLUMETRIC_DIVISOR || 0) * count;
            const actual = (Number(p.weightKg) || 0) * count;
            return (
              <tr key={i} className={cn(pieceEdit === i && "bg-muted/60")}>
                <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                <td className="px-3 py-2">{fmt(Number(p.weightKg), 3)}</td>
                <td className="px-3 py-2">{count}</td>
                <td className="px-3 py-2">{p.lengthCm || "0"}</td>
                <td className="px-3 py-2">{p.widthCm || "0"}</td>
                <td className="px-3 py-2">{p.heightCm || "0"}</td>
                <td className="px-3 py-2">{fmt(vol, 3)}</td>
                <td className="px-3 py-2 font-medium">{fmt(Math.max(actual, vol), 3)}</td>
                <RowActions what={`piece row ${i + 1}`} onEdit={() => editPiece(i)} onDelete={() => set("pieces", sheet.pieces.filter((_, j) => j !== i))} />
              </tr>
            );
          })}
        </Grid>
      </Fold>

      <Fold
        id="awb-fold-performa"
        title="performa details"
        open={open.performa}
        onToggle={() => toggle("performa")}
        invalid={bad("awb-contents")}
        summary={`${sheet.contents.length} ${sheet.contents.length === 1 ? "item" : "items"}`}
      >
        <Group title="Manifest GST detail">
          <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
            <SelectBox id="awb-csb" label="CSB type" value={sheet.csbType} onChange={(v) => set("csbType", v)} options={AWB_CSB_TYPES} placeholder="Select" />
            <SelectBox id="awb-terms" label="Term of invoice" value={sheet.termOfInvoice} onChange={(v) => set("termOfInvoice", v)} options={AWB_TERMS_OF_INVOICE} placeholder="Select" />
            <YesNo label="GST invoice" value={sheet.gst.gstInvoice === "1"} onChange={(v) => setGst("gstInvoice", v ? "1" : "0")} />
            <TextBox id="awb-invoice-no" label="Invoice no." mono value={sheet.invoiceNo} onChange={(v) => set("invoiceNo", v)} />
            <TextBox id="awb-invoice-date" label="Invoice date" type="date" value={sheet.invoiceDate} onChange={(v) => set("invoiceDate", v)} />
            <SelectBox id="awb-export-reason" label="Export reason" className="@3xl:col-span-2" value={sheet.exportReason} onChange={(v) => set("exportReason", v)} options={AWB_EXPORT_REASONS} placeholder="Select" />
            <SelectBox id="awb-format" label="Format" value={sheet.gst.format} onChange={(v) => setGst("format", v)} options={AWB_FORMATS} placeholder="Select" />
            {provider?.dialect === "ICL" && (
              <>
                <SelectBox
                  id="awb-business-type"
                  label="Business type"
                  value={sheet.businessType ?? ""}
                  onChange={(v) => set("businessType", v)}
                  options={AWB_BUSINESS_TYPES}
                  placeholder="B2C (default)"
                />
                <YesNo label="Self invoice" value={Boolean(sheet.selfInvoice)} onChange={(v) => set("selfInvoice", v)} />
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => toggle("moreGst")}
            aria-expanded={open.moreGst}
            className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", open.moreGst && "rotate-180")} aria-hidden />
            LUT, IGST, bank and e-way bill
          </button>
          {open.moreGst && (
            <div className="mt-3 grid grid-cols-2 gap-3 @3xl:grid-cols-4">
              {gstField("lutIgst", "LUT / IGST (Y/N)")}
              {gstField("totalIgst", "Total IGST", { inputMode: "decimal", right: true })}
              {gstField("payOfIgst", "Pay of IGST")}
              {gstField("lutNumber", "LUT number", { mono: true })}
              {gstField("lutIssueDate", "LUT issue date", { type: "date" })}
              {gstField("lutTillDate", "LUT valid till", { type: "date" })}
              {gstField("iecNo", "IEC no.", { mono: true })}
              {gstField("bankAdCode", "Bank AD code", { mono: true })}
              {gstField("bankAccount", "Bank account", { mono: true })}
              {gstField("bankIfsc", "Bank IFSC", { mono: true })}
              {gstField("exchangeRate", "Exchange rate", { inputMode: "decimal", right: true })}
              {gstField("firm", "Firm")}
              {gstField("nfei", "NFEI")}
              {gstField("eCommerce", "E-commerce (0/1)")}
              {gstField("meisScheme", "MEIS scheme (0/1)")}
              <TextBox id="awb-eawb" label="E-way bill no." mono value={sheet.eawbNo} onChange={(v) => set("eawbNo", v)} />
              <TextBox id="awb-eawb-date" label="E-way bill date" type="date" value={sheet.eawbDate} onChange={(v) => set("eawbDate", v)} />
              <TextBox id="awb-eawb-exp" label="E-way bill expiry" type="date" value={sheet.eawbExpDate} onChange={(v) => set("eawbExpDate", v)} />
            </div>
          )}
        </Group>

        <div id="awb-contents" className="grid grid-cols-2 items-end gap-3 sm:grid-cols-4 @5xl:grid-cols-[5.5rem_minmax(0,2fr)_minmax(0,1fr)_5rem_6rem_6rem_6rem_7rem_5rem_auto]">
          <SelectBox
            id="awb-line-box"
            label="Box no"
            value={lineDraft.box}
            onChange={(v) => setLineDraft((d) => ({ ...d, box: v }))}
            options={Array.from({ length: Math.max(1, totalPieces) }, (_, b) => [String(b + 1), `Box-${b + 1}`] as [string, string])}
          />
          <TextBox id="awb-line-description" label="Description" list={ids.catalog} invalid={Boolean(draftError.lines) && !lineDraft.description.trim()} value={lineDraft.description} onChange={setLineDescription} onEnter={addLine} />
          <TextBox id="awb-line-hs" label="HSN code" mono value={lineDraft.hsCode} onChange={(v) => setLineDraft((d) => ({ ...d, hsCode: v }))} onEnter={addLine} />
          <TextBox id="awb-line-qty" label="Quantity" inputMode="numeric" right value={lineDraft.quantity} onChange={(v) => setLineDraft((d) => ({ ...d, quantity: v }))} onEnter={addLine} />
          <TextBox id="awb-line-weight" label="Weight" inputMode="decimal" right value={lineDraft.weightKg} onChange={(v) => setLineDraft((d) => ({ ...d, weightKg: v }))} onEnter={addLine} />
          <SelectBox id="awb-line-unit" label="Unit" value={lineDraft.unit} onChange={(v) => setLineDraft((d) => ({ ...d, unit: v }))} options={AWB_UNITS} />
          <TextBox id="awb-line-rate" label="Rate" inputMode="decimal" right value={lineDraft.rate} onChange={(v) => setLineDraft((d) => ({ ...d, rate: v }))} onEnter={addLine} />
          <TextBox id="awb-line-amount" label="Amount" readOnly right value={fmt((Number(lineDraft.quantity) || 0) * (Number(lineDraft.rate) || 0))} />
          <TextBox id="awb-line-igst" label="IGST %" inputMode="decimal" right value={lineDraft.igstPercent} onChange={(v) => setLineDraft((d) => ({ ...d, igstPercent: v }))} onEnter={addLine} />
          <AddButton onClick={addLine} editing={lineEdit !== null} />
        </div>
        {draftError.lines && <FieldError>{draftError.lines}</FieldError>}
        {bad("awb-contents") && !draftError.lines && <FieldError>Add at least one item to the proforma.</FieldError>}
        <div className="flex flex-wrap justify-between gap-2 text-xs font-medium text-foreground">
          <span>Total record: {sheet.contents.length}</span>
          <span>Quantity: {lineTotals.quantity}</span>
          <span>Weight: {fmt(lineTotals.weight, 3)}</span>
          <span>Amount: {fmt(lineTotals.amount)}</span>
        </div>
        <Grid head={["Box no", "Description", "HS code", "Quantity", "Weight", "Unit", "Rate", "Amount", "IGST %", "IGST amount", "Action"]} empty={sheet.contents.length === 0}>
          {sheet.contents.map((c, i) => {
            const amount = (Number(c.quantity) || 0) * (Number(c.rate) || 0);
            return (
              <tr key={i} className={cn(lineEdit === i && "bg-muted/60")}>
                <td className="whitespace-nowrap px-3 py-2">Box-{c.box || 1}</td>
                <td className="px-3 py-2">{c.description}</td>
                <td className="px-3 py-2 font-mono">{c.hsCode || "—"}</td>
                <td className="px-3 py-2">{c.quantity}</td>
                <td className="px-3 py-2">{fmt(Number(c.weightKg), 3)}</td>
                <td className="px-3 py-2">{c.unit || "PCS"}</td>
                <td className="px-3 py-2">{fmt(Number(c.rate))}</td>
                <td className="px-3 py-2 font-medium">{fmt(amount)}</td>
                <td className="px-3 py-2">{c.igstPercent || "0"}</td>
                <td className="px-3 py-2">{fmt((amount * (Number(c.igstPercent) || 0)) / 100)}</td>
                <RowActions what={c.description || `item ${i + 1}`} onEdit={() => editLine(i)} onDelete={() => set("contents", sheet.contents.filter((_, j) => j !== i))} />
              </tr>
            );
          })}
        </Grid>
      </Fold>

      <Fold id="awb-fold-charges" title="Charge details" open={open.charges} onToggle={() => toggle("charges")} summary={chargeTotal ? `₹${fmt(chargeTotal)}` : undefined}>
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-6">
          {(
            [
              ["freight", "Contract charges"],
              ["other", "Other charges"],
              ["insurance", "Insurance"],
              ["discount", "Discount"],
              ["specify", "Specify charges"],
            ] as const
          ).map(([k, label]) => (
            <TextBox
              key={k}
              id={`awb-charge-${k}`}
              label={label}
              inputMode="decimal"
              right
              value={sheet.charges[k]}
              onChange={(v) => update((s) => ({ ...s, charges: { ...s.charges, [k]: v } }))}
            />
          ))}
          <TextBox id="awb-charge-total" label="Total amount" readOnly right value={fmt(chargeTotal)} />
        </div>
      </Fold>

      <Fold id="awb-fold-buyer" title="Buyer details" open={open.buyer} onToggle={() => toggle("buyer")} summary={sheet.buyerSameAsConsignee ? "same as consignee" : sheet.buyer.name}>
        <div className="grid gap-3 @3xl:grid-cols-[minmax(0,1fr)_14rem]">
          <Tick label="Buyer is the consignee" checked={sheet.buyerSameAsConsignee} onChange={(v) => set("buyerSameAsConsignee", v)} />
          <SelectBox id="awb-buyer-type" label="Person" value={sheet.buyerType} onChange={(v) => set("buyerType", v)} options={["Individual", "Business"]} />
        </div>
        {!sheet.buyerSameAsConsignee && party("buyer")}
      </Fold>

      <Fold
        id="awb-fold-carrier"
        title={carrierFields === "UPS" ? "UPS details" : carrierFields === "FEDEX" ? "FedEx details" : "FedEx / UPS details"}
        open={open.carrier}
        onToggle={() => toggle("carrier")}
        summary={carrierFields ? undefined : "only for FedEx or UPS"}
      >
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
          {(carrierFields === "UPS" ? [] : AWB_FEDEX_FIELDS).map(([k, label]) => (
            <TextBox key={k} id={`awb-fedex-${k}`} label={label} value={sheet.fedex[k] ?? ""} onChange={(v) => update((s) => ({ ...s, fedex: { ...s.fedex, [k]: v } }))} />
          ))}
          {(carrierFields === "FEDEX" ? [] : AWB_UPS_FIELDS).map(([k, label]) => (
            <TextBox key={k} id={`awb-ups-${k}`} label={label} value={sheet.ups[k] ?? ""} onChange={(v) => update((s) => ({ ...s, ups: { ...s.ups, [k]: v } }))} />
          ))}
        </div>
      </Fold>

      <Group title="Shipment details">
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)]">
          <TextBox id="awb-ref" label="Reference no." required invalid={bad("awb-ref")} mono value={sheet.customerRefNo} onChange={(v) => set("customerRefNo", v)} />
          <TextBox id="awb-content" label="Content" required list={ids.catalog} invalid={bad("awb-content")} value={sheet.content} onChange={(v) => set("content", v.toUpperCase())} />
          <TextBox id="awb-instruction" label="Instruction" className="col-span-2 @3xl:col-span-1" value={sheet.instruction} onChange={(v) => set("instruction", v)} />
        </div>
        {!sheet.content && sheet.contents.length > 0 && (
          <button
            type="button"
            className="mt-2 text-xs font-medium text-foreground underline underline-offset-2"
            onClick={() => set("content", [...new Set(sheet.contents.map((c) => c.description.toUpperCase()))].join(", ").slice(0, 200))}
          >
            Fill content from the proforma
          </button>
        )}
      </Group>
    </>
  );

  const kycMode = (
    <Group title="KYC">
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        <SelectBox id="awb-kyc-type" label="KYC document type" value={sheet.kycDocumentType} onChange={(v) => set("kycDocumentType", v)} options={AWB_DOCUMENT_TYPES} placeholder="Select" />
        <TextBox id="awb-kyc-no" label="Document no." mono value={sheet.shipper.documentNo} onChange={(v) => setParty("shipper", "documentNo", v)} />
        <TextBox id="awb-otp" label="OTP" mono inputMode="numeric" value={sheet.otp} onChange={(v) => set("otp", v)} />
        <TextBox id="awb-lsp" label="LSP type" mono value={sheet.lspType} onChange={(v) => set("lspType", v.toUpperCase())} />
        <Tick label="Send ID photos from the pickup" checked={sheet.attachKycPhotos} onChange={(v) => set("attachKycPhotos", v)} />
        <Tick label="Ask for the proforma" checked={sheet.requirePerforma} onChange={(v) => set("requirePerforma", v)} />
        <Tick label="Ask for the label" checked={sheet.requireLabel} onChange={(v) => set("requireLabel", v)} />
      </div>
      <p className="mt-4 text-sm text-muted-foreground">
        {pickup?.kycPhotos.length
          ? `ID photos on file: ${pickup.kycPhotos.map((p) => p.label).join(", ")}. The first two are sent when ticked.`
          : "No ID photos on this order. Add them in Parcel & Contents on the order."}
      </p>
    </Group>
  );

  return (
    <Card>
      <CardContent className="space-y-6 pt-5">
        {/* Suggestion lists behind the fields, as Xpresion's lookups offer them. */}
        <datalist id={ids.origins}>
          {ORIGIN_SUGGESTIONS.map(([code, name]) => (
            <option key={code} value={code} label={name} />
          ))}
        </datalist>
        <datalist id={ids.countries}>
          {suggestions.countries.map((c) => (
            <option key={c.code} value={c.code.toUpperCase()} label={c.name} />
          ))}
        </datalist>
        <datalist id={ids.products}>
          {PRODUCT_SUGGESTIONS.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <datalist id={ids.vendors}>
          {VENDOR_SUGGESTIONS.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <datalist id={ids.services}>
          {suggestions.services.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <datalist id={ids.catalog}>
          {suggestions.catalog.map((c) => (
            <option key={c.id} value={c.name} label={c.hsCode ? `HSN ${c.hsCode}` : undefined} />
          ))}
        </datalist>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-36">
              <SegmentedControl
                ariaLabel="AWB or KYC"
                options={[
                  { value: "AWB", label: "AWB" },
                  { value: "KYC", label: "KYC" },
                ]}
                value={mode}
                onChange={setMode}
              />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">{title}</h2>
              <p className="text-sm text-muted-foreground">
                {order ? "Filled in from the order and the pickup. Check it, then save to book the AWB." : "Not linked to an order: fill in every field."}
              </p>
            </div>
          </div>
          <div role="group" aria-label="Book through" className="flex flex-wrap items-center gap-2">
            {providers.map((p) => {
              const active = sheet.providerCode === p.code;
              return (
                <button
                  key={p.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => switchProvider(p.code)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-[transform,opacity] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                    active ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground hover:bg-muted",
                  )}
                >
                  {p.name}
                  {!p.configured && <span className={cn("text-xs font-normal", active ? "text-background/70" : "text-muted-foreground")}>not set up</span>}
                </button>
              );
            })}
          </div>
        </div>

        {bookings.length > 0 && <AwbBookingsList bookings={bookings} />}

        <form
          noValidate
          data-draft="managed"
          className="@container space-y-7"
          onSubmit={(e) => {
            e.preventDefault();
            if (check()) showToast({ variant: "success", title: "Every required field is filled in." });
          }}
        >
          {mode === "AWB" ? awbMode : kycMode}

          {provider && !provider.configured && (
            <p className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-sm text-warning">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {provider.name}&apos;s API login is not set on this server yet, so it cannot book. Preview still works.
            </p>
          )}
          {booked && (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground">
              Already booked with {booked.providerName}: AWB <span className="font-mono">{booked.awbNo}</span>. Saving again creates a second AWB.
            </p>
          )}
          {missing.length > 0 && <FieldError>{`${missing.length} required ${missing.length === 1 ? "field is" : "fields are"} empty, marked in red.`}</FieldError>}
          {bookError && <FieldError>{bookError}</FieldError>}
          {duplicate && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-sm text-warning">
              <span>{duplicate}</span>
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="secondary" size="sm">
                    Book anyway
                  </Button>
                }
                title="Book a second AWB?"
                description={`This creates another AWB with ${provider?.name ?? "the provider"} for ref ${sheet.customerRefNo}, billed separately.`}
                confirmLabel="Book again"
                variant="danger"
                onConfirm={() => book(true)}
              />
            </div>
          )}

          {/* The footer strip of the Xpresion screen: who books it, then the actions. */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3">
            <dl className="flex flex-wrap gap-x-8 gap-y-1 text-xs text-muted-foreground">
              <div className="flex gap-1.5">
                <dt>AWB UserID:</dt>
                <dd className="font-mono text-foreground">{provider?.userId ?? "not set"}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt>Provider:</dt>
                <dd className="text-foreground">{provider?.name ?? "—"}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt>Invoice No:</dt>
                <dd className="font-mono text-foreground">{sheet.invoiceNo || "—"}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="ghost">
                Check
              </Button>
              <Button type="button" variant="ghost" onClick={showPreview} isLoading={previewing}>
                <Eye className="h-4 w-4" aria-hidden /> Preview
              </Button>
              <ConfirmDialog
                trigger={
                  <Button type="button" variant="secondary">
                    Cancel
                  </Button>
                }
                title={onCancel ? "Leave this AWB?" : "Discard the changes?"}
                description="Your edits to this sheet are thrown away and it is filled in from the order again."
                confirmLabel={onCancel ? "Leave" : "Discard"}
                variant="danger"
                onConfirm={() => {
                  discard();
                  onCancel?.();
                }}
              />
              {provider?.configured ? (
                <SaveButton
                  providerName={provider.name}
                  summary={`${sheet.consignee.name || "the consignee"}, ${totalPieces} ${totalPieces === 1 ? "piece" : "pieces"}, ${fmt(weights.chargeable, 3)} kg to ${sheet.destinationName || "?"}`}
                  onCheck={check}
                  onConfirm={() => book(false)}
                />
              ) : (
                <Button type="button" disabled title="This provider's API login is not set yet">
                  Save
                </Button>
              )}
            </div>
          </div>
        </form>

        <CustomerLookup open={lookup === "shipper"} onClose={() => setLookup(null)} onPick={pickShipper} />
        <RecipientLookup customerId={shipperCustomerId} open={lookup === "consignee"} onClose={() => setLookup(null)} onPick={pickConsignee} />

        {preview && (
          <Dialog open onOpenChange={(o) => !o && setPreview(null)}>
            <DialogContent title="Request preview" description={`What saving would send to ${preview.url}. Nothing has been sent. The password is hidden.`} className="max-w-3xl">
              <pre className="max-h-[60vh] overflow-auto overscroll-contain rounded-lg bg-muted p-3 font-mono text-xs text-foreground">
                {JSON.stringify(preview.payload, null, 2)}
              </pre>
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(JSON.stringify(preview.payload, null, 2));
                    showToast({ variant: "success", title: "Copied" });
                  }}
                >
                  <Copy className="h-4 w-4" aria-hidden /> Copy JSON
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </CardContent>
    </Card>
  );
}

/** Checks the sheet first; only a complete one gets the confirmation, then the booking. */
function SaveButton({
  providerName,
  summary,
  onCheck,
  onConfirm,
}: {
  providerName: string;
  summary: string;
  onCheck: () => boolean;
  onConfirm: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  return (
    <>
      <Button type="button" isLoading={sending} onClick={() => onCheck() && setConfirming(true)}>
        Save
      </Button>
      {confirming && (
        <Dialog open onOpenChange={(o) => !o && !sending && setConfirming(false)}>
          <DialogContent title={`Book this AWB with ${providerName}?`} description={`This sends it to ${providerName} and creates a real AWB: ${summary}.`}>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" disabled={sending} onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                isLoading={sending}
                onClick={async () => {
                  setSending(true);
                  try {
                    await onConfirm();
                  } finally {
                    setSending(false);
                    setConfirming(false);
                  }
                }}
              >
                Book AWB
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
