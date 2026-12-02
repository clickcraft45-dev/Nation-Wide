"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { DateField } from "@/components/ui/date-field";
import {
  INVOICE_SCHEDULE_COLUMNS,
  customInvoiceLineTotal,
  customInvoiceTotal,
  type CustomInvoiceLineDto,
  type InvoiceScheduleColumnKey,
} from "@nationwide/shared-types";

/** Every choosable column, in print order: what the table shows until some are switched off. */
export const ALL_SCHEDULE_COLUMNS: InvoiceScheduleColumnKey[] =
  INVOICE_SCHEDULE_COLUMNS.map((c) => c.key);

/**
 * A row as it is being typed. Every field is a string because that is what an input holds — a
 * half-typed "12." is not a number, and coercing on every keystroke is what makes a field fight
 * back while someone is still typing in it.
 */
export interface CustomInvoiceLineForm {
  awbNumber: string;
  supplyDate: string;
  destination: string;
  pieces: string;
  network: string;
  service: string;
  weightKg: string;
  amount: string;
  otherCharges: string;
  pss: string;
  fsc: string;
  /** Amounts for the invoice's own named charge columns, by position. */
  extras: string[];
}

export const emptyCustomInvoiceLine: CustomInvoiceLineForm = {
  awbNumber: "",
  supplyDate: "",
  destination: "",
  pieces: "",
  network: "",
  service: "",
  weightKg: "",
  amount: "",
  otherCharges: "",
  pss: "",
  fsc: "",
  extras: [],
};

const num = (value: string): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** The wire shape. Blank optional fields are omitted rather than sent as empty strings. */
export function toCustomInvoiceLine(
  row: CustomInvoiceLineForm,
): CustomInvoiceLineDto {
  return {
    awbNumber: row.awbNumber.trim() || undefined,
    // A date input gives YYYY-MM-DD; the server wants an instant.
    supplyDate: row.supplyDate
      ? new Date(`${row.supplyDate}T00:00:00`).toISOString()
      : undefined,
    destination: row.destination.trim() || undefined,
    pieces: row.pieces ? Math.round(num(row.pieces)) : undefined,
    network: row.network.trim() || undefined,
    service: row.service.trim() || undefined,
    weightKg: row.weightKg ? num(row.weightKg) : undefined,
    amount: num(row.amount),
    otherCharges: row.otherCharges ? num(row.otherCharges) : undefined,
    pss: row.pss ? num(row.pss) : undefined,
    fsc: row.fsc ? num(row.fsc) : undefined,
    extras: row.extras.some((v) => v.trim()) ? row.extras.map(num) : undefined,
  };
}

export const rupees = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What the schedule adds up to, using the same helper the server invoices from. */
export function customInvoiceLinesTotal(rows: CustomInvoiceLineForm[]): number {
  return customInvoiceTotal(rows.map(toCustomInvoiceLine));
}

const CELL =
  "glass-field h-9 w-full rounded-md px-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The freight schedule behind a custom invoice — the shipment list the office already bills
 * from, typed in as it is read off: a row per AWB, with freight, GMR, PSS and fuel in their own
 * columns rather than pre-added into one number nobody can check afterwards.
 *
 * Scrolls sideways rather than wrapping. Twelve columns will not fit a laptop, and a row that
 * wraps mid-shipment is harder to proof-read than one you scroll to.
 */
export function CustomInvoiceLines({
  rows,
  onChange,
  columns = ALL_SCHEDULE_COLUMNS,
  onColumnsChange,
  extraLabels = [],
  onExtraLabelsChange,
}: {
  rows: CustomInvoiceLineForm[];
  onChange: (rows: CustomInvoiceLineForm[]) => void;
  /** The columns switched on. The serial number and the total are always shown. */
  columns?: InvoiceScheduleColumnKey[];
  onColumnsChange?: (columns: InvoiceScheduleColumnKey[]) => void;
  /** Names of the charge columns the office added ("US Inbound Fee"), at most three. */
  extraLabels?: string[];
  onExtraLabelsChange?: (labels: string[]) => void;
}) {
  const [newLabel, setNewLabel] = useState("");
  function addExtraLabel() {
    const label = newLabel.trim();
    if (!label || !onExtraLabelsChange || extraLabels.length >= 3) return;
    onExtraLabelsChange([...extraLabels, label]);
    setNewLabel("");
  }
  function removeExtraLabel(index: number) {
    if (!onExtraLabelsChange) return;
    onExtraLabelsChange(extraLabels.filter((_, i) => i !== index));
    // Every row loses that column's amount too, so the rest stay lined up with their labels.
    onChange(
      rows.map((row) => ({
        ...row,
        extras: row.extras.filter((_, i) => i !== index),
      })),
    );
  }
  const updateExtra = (rowIndex: number, extraIndex: number, value: string) =>
    onChange(
      rows.map((row, i) => {
        if (i !== rowIndex) return row;
        const extras = extraLabels.map((_, k) => row.extras[k] ?? "");
        extras[extraIndex] = value;
        return { ...row, extras };
      }),
    );
  const show = (key: InvoiceScheduleColumnKey) => columns.includes(key);
  function toggleColumn(key: InvoiceScheduleColumnKey) {
    if (!onColumnsChange) return;
    if (columns.includes(key)) {
      onColumnsChange(columns.filter((c) => c !== key));
      return;
    }
    // A column ticked back on returns to its usual place, before the first column that normally
    // follows it, so the order the office arranged for the others is kept.
    const rank = (c: InvoiceScheduleColumnKey) => ALL_SCHEDULE_COLUMNS.indexOf(c);
    const at = columns.findIndex((c) => rank(c) > rank(key));
    onColumnsChange(
      at === -1 ? [...columns, key] : [...columns.slice(0, at), key, ...columns.slice(at)],
    );
  }
  /** Moves a chosen column one place left or right in the printed order. */
  function moveColumn(index: number, by: -1 | 1) {
    if (!onColumnsChange) return;
    const target = index + by;
    if (target < 0 || target >= columns.length) return;
    const next = [...columns];
    [next[index], next[target]] = [next[target], next[index]];
    onColumnsChange(next);
  }
  const columnLabel = (key: InvoiceScheduleColumnKey) =>
    INVOICE_SCHEDULE_COLUMNS.find((c) => c.key === key)?.label ?? key;
  const update = (
    index: number,
    field: keyof CustomInvoiceLineForm,
    value: string,
  ) =>
    onChange(
      rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );

  const addRow = () => onChange([...rows, { ...emptyCustomInvoiceLine }]);
  const removeRow = (index: number) =>
    onChange(rows.filter((_, i) => i !== index));

  if (rows.length === 0) {
    return (
      <button
        type="button"
        onClick={addRow}
        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
        Bill a list of shipments instead
      </button>
    );
  }

  return (
    <div className="space-y-3">
      {onColumnsChange && (
        <fieldset className="rounded-lg border border-border px-3 py-2">
          <legend className="px-1 text-xs font-medium text-muted-foreground">
            Columns to show (S.No and Total are always shown)
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {INVOICE_SCHEDULE_COLUMNS.map((column) => (
              <label
                key={column.key}
                className="inline-flex min-h-8 items-center gap-1.5 text-xs text-foreground"
              >
                <input
                  type="checkbox"
                  checked={columns.includes(column.key)}
                  onChange={() => toggleColumn(column.key)}
                />
                {column.label}
              </label>
            ))}
          </div>
          {columns.length > 1 && (
            <div className="mt-2 space-y-1 border-t border-border pt-2">
              <p className="text-xs text-muted-foreground">
                Printed order on the PDF (your named charge columns print after Amount)
              </p>
              <ol className="flex flex-wrap gap-1.5">
                {columns.map((key, i) => (
                  <li
                    key={key}
                    className="inline-flex items-center rounded-full border border-border bg-muted text-xs text-foreground"
                  >
                    <button
                      type="button"
                      onClick={() => moveColumn(i, -1)}
                      disabled={i === 0}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                      aria-label={`Move ${columnLabel(key)} left`}
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <span className="px-0.5">{columnLabel(key)}</span>
                    <button
                      type="button"
                      onClick={() => moveColumn(i, 1)}
                      disabled={i === columns.length - 1}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30"
                      aria-label={`Move ${columnLabel(key)} right`}
                    >
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </fieldset>
      )}
      {onExtraLabelsChange && (
        <div className="space-y-2 rounded-lg border border-border px-3 py-2">
          <p className="text-xs font-medium text-muted-foreground">
            Add your own charge column (for example US Inbound Fee), up to 3
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {extraLabels.map((label, i) => (
              <span
                key={`${label}-${i}`}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-foreground"
              >
                {label}
                <button
                  type="button"
                  onClick={() => removeExtraLabel(i)}
                  className="rounded-full p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Remove the ${label} column`}
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </span>
            ))}
            {extraLabels.length < 3 && (
              <>
                <input
                  className={`${CELL} max-w-48`}
                  value={newLabel}
                  maxLength={30}
                  onChange={(e) => setNewLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addExtraLabel();
                    }
                  }}
                  placeholder="Column name"
                  aria-label="New charge column name"
                />
                <button
                  type="button"
                  onClick={addExtraLabel}
                  disabled={!newLabel.trim()}
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-dashed border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  Add column
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-y-1 text-xs">
          <thead>
            <tr className="text-left text-[11px] text-muted-foreground">
              <th className="w-8 px-1 font-medium">#</th>
              {show("awb") && <th className="px-1 font-medium">AWB No.</th>}
              {show("date") && (
                <th className="min-w-37.5 px-1 font-medium">Date</th>
              )}
              {show("destination") && (
                <th className="px-1 font-medium">Destination</th>
              )}
              {show("pieces") && <th className="px-1 font-medium">Pcs</th>}
              {show("network") && <th className="px-1 font-medium">Network</th>}
              {show("service") && <th className="px-1 font-medium">D/S</th>}
              {show("weight") && (
                <th className="px-1 font-medium">Weight (kg)</th>
              )}
              {show("amount") && <th className="px-1 font-medium">Amount</th>}
              {extraLabels.map((label, i) => (
                <th key={`${label}-${i}`} className="px-1 font-medium">
                  {label}
                </th>
              ))}
              {show("customsDuty") && (
                <th className="px-1 font-medium">Customs Duty</th>
              )}
              {show("pss") && <th className="px-1 font-medium">PSS</th>}
              {show("fsc") && <th className="px-1 font-medium">FSC</th>}
              <th className="px-1 text-right font-medium">Total</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                <td className="px-1 text-muted-foreground">{index + 1}</td>
                {show("awb") && (
                  <td className="px-1">
                    <input
                      className={CELL}
                      value={row.awbNumber}
                      onChange={(e) =>
                        update(index, "awbNumber", e.target.value)
                      }
                      placeholder="6003402616"
                      aria-label={`AWB number, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("date") && (
                  <td className="px-1">
                    {/* The app's own calendar, not the browser's — the native picker ignores the
                      theme entirely and renders a bright system-blue dialog over a dark page. */}
                    <DateField
                      id={`schedule-date-${index}`}
                      title="Date of supply"
                      placeholder="Pick a date"
                      value={row.supplyDate}
                      onChange={(iso) => update(index, "supplyDate", iso)}
                    />
                  </td>
                )}
                {show("destination") && (
                  <td className="px-1">
                    <input
                      className={CELL}
                      value={row.destination}
                      onChange={(e) =>
                        update(index, "destination", e.target.value)
                      }
                      placeholder="U.S.A"
                      aria-label={`Destination, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("pieces") && (
                  <td className="px-1">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      className={CELL}
                      value={row.pieces}
                      onChange={(e) => update(index, "pieces", e.target.value)}
                      placeholder="1"
                      aria-label={`Pieces, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("network") && (
                  <td className="px-1">
                    <input
                      className={CELL}
                      value={row.network}
                      onChange={(e) => update(index, "network", e.target.value)}
                      placeholder="FDX"
                      aria-label={`Network, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("service") && (
                  <td className="px-1">
                    <input
                      className={CELL}
                      value={row.service}
                      onChange={(e) => update(index, "service", e.target.value)}
                      placeholder="SPX"
                      aria-label={`Service, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("weight") && (
                  <td className="px-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className={CELL}
                      value={row.weightKg}
                      onChange={(e) =>
                        update(index, "weightKg", e.target.value)
                      }
                      placeholder="0.50"
                      aria-label={`Weight, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("amount") && (
                  <td className="px-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className={CELL}
                      value={row.amount}
                      onChange={(e) => update(index, "amount", e.target.value)}
                      placeholder="0.00"
                      aria-label={`Amount, row ${index + 1}`}
                    />
                  </td>
                )}
                {extraLabels.map((label, k) => (
                  <td key={`${label}-${k}`} className="px-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className={CELL}
                      value={row.extras[k] ?? ""}
                      onChange={(e) => updateExtra(index, k, e.target.value)}
                      placeholder="0.00"
                      aria-label={`${label}, row ${index + 1}`}
                    />
                  </td>
                ))}
                {show("customsDuty") && (
                  <td className="px-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className={CELL}
                      value={row.otherCharges}
                      onChange={(e) =>
                        update(index, "otherCharges", e.target.value)
                      }
                      placeholder="0.00"
                      aria-label={`Customs duty, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("pss") && (
                  <td className="px-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className={CELL}
                      value={row.pss}
                      onChange={(e) => update(index, "pss", e.target.value)}
                      placeholder="0"
                      aria-label={`PSS, row ${index + 1}`}
                    />
                  </td>
                )}
                {show("fsc") && (
                  <td className="px-1">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      className={CELL}
                      value={row.fsc}
                      onChange={(e) => update(index, "fsc", e.target.value)}
                      placeholder="0.00"
                      aria-label={`FSC, row ${index + 1}`}
                    />
                  </td>
                )}
                <td className="whitespace-nowrap px-1 text-right font-medium text-foreground">
                  {rupees(customInvoiceLineTotal(toCustomInvoiceLine(row)))}
                </td>
                <td className="px-1">
                  <button
                    type="button"
                    onClick={() => removeRow(index)}
                    className="rounded-md p-1.5 text-muted-foreground transition-colors hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={`Remove row ${index + 1}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden />
          Add shipment
        </button>
        <p className="text-sm">
          <span className="text-muted-foreground">
            {rows.length} shipment{rows.length === 1 ? "" : "s"} ·{" "}
          </span>
          <span className="font-semibold text-foreground">
            {rupees(customInvoiceLinesTotal(rows))}
          </span>
          <span className="text-muted-foreground"> including GST</span>
        </p>
      </div>
    </div>
  );
}
