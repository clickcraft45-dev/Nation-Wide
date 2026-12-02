"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Paperclip, Plus, Trash2, X } from "lucide-react";
import type { CouponDto, OrderDto, OrderPaymentSplitDto, PaymentMethodCode } from "@nationwide/shared-types";
import { isCouponUsable } from "@nationwide/shared-types";
import { apiClient } from "@/lib/api-client";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";

type ManualMethod = "CASH" | "UPI" | "BANK_TRANSFER";

const METHODS: { value: ManualMethod; label: string }[] = [
  { value: "CASH", label: "Cash" },
  { value: "UPI", label: "UPI" },
  { value: "BANK_TRANSFER", label: "Bank Transfer" },
];

/** One part of a split payment as typed: strings, so a half-typed "2." is kept. */
type PartForm = { method: ManualMethod; amount: string; reference: string };

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface MarkPaidDetails {
  method: PaymentMethodCode;
  amount: number;
  /** Two or more parts when the payment came in more than one way; they add up to `amount`. */
  payments?: OrderPaymentSplitDto[];
  payerName?: string;
  note?: string;
  /** A discount code to apply. The server re-checks it — this is only what was typed. */
  couponCode?: string;
  /** A photo of the proof of payment. Uploaded after the payment is recorded. */
  proofFile?: File;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/**
 * Recording a payment, with who it came from.
 *
 * Cash and UPI arrive from whoever happens to be at the door — a relative, an office manager, a
 * driver — and the question "who actually paid this" is the one asked weeks later when the
 * customer disputes it. So the payer and a free-text note are collected at the moment the money
 * is recorded, not reconstructed afterwards from memory.
 */
export function MarkPaidDialog({
  trigger,
  order,
  onConfirm,
}: {
  trigger: ReactNode;
  order: OrderDto;
  onConfirm: (details: MarkPaidDetails) => void;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<ManualMethod | "SPLIT">("CASH");
  const [parts, setParts] = useState<PartForm[]>([
    { method: "CASH", amount: "", reference: "" },
    { method: "UPI", amount: "", reference: "" },
  ]);
  const [amount, setAmount] = useState(order.paidAmount?.toString() ?? "");
  const [payerName, setPayerName] = useState(order.customerName ?? "");
  const [note, setNote] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const proofInput = useRef<HTMLInputElement>(null);
  // The live codes, fetched once the dialog is actually opened. Only ever used to preview what a
  // code takes off — the server validates and redeems it when the payment is recorded, so a
  // stale list here cannot apply a discount that is no longer real.
  const [coupons, setCoupons] = useState<CouponDto[]>([]);

  useEffect(() => {
    if (!open || coupons.length > 0) return;
    apiClient
      .get<CouponDto[]>("/admin/coupons")
      .then(setCoupons)
      .catch(() => setCoupons([]));
  }, [open, coupons.length]);

  const typedCode = couponCode.trim().toUpperCase();
  const matchedCoupon = coupons.find((c) => c.code === typedCode);
  const usableCoupon = matchedCoupon && isCouponUsable(matchedCoupon) ? matchedCoupon : null;
  const discount = usableCoupon?.discountAmount ?? 0;
  const payable = Math.max(Number(amount || 0) - discount, 0);
  // What the split must add up to: the money collected, after any coupon.
  const collect = round2(usableCoupon ? payable : Number(amount || 0));
  const isSplit = method === "SPLIT";
  const partsTotal = round2(parts.reduce((sum, part) => sum + (Number(part.amount) || 0), 0));
  const partsGap = round2(collect - partsTotal);
  const partsOk =
    !isSplit || (parts.every((part) => Number(part.amount) > 0) && collect > 0 && Math.abs(partsGap) < 0.01);
  const patchPart = (index: number, patch: Partial<PartForm>) =>
    setParts((all) => all.map((part, i) => (i === index ? { ...part, ...patch } : part)));
  /** Typing one of two amounts fills the other with what is left, as the partner app does. */
  const setPartAmount = (index: number, value: string) =>
    setParts((all) => {
      const next = all.map((part, i) => (i === index ? { ...part, amount: value } : part));
      if (next.length === 2 && collect > 0) {
        const rest = round2(collect - (Number(value) || 0));
        const other = 1 - index;
        if (value.trim() && rest > 0) next[other] = { ...next[other], amount: String(rest) };
      }
      return next;
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <DialogContent
          title="Mark payment as paid"
          description={`Order ${order.shipments[0]?.internalTrackingNumber ?? order.id.slice(0, 8)}`}
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="paid-amount">Amount</Label>
              <Input
                id="paid-amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="method">Payment method</Label>
              <NativeSelect
                id="method"
                value={method}
                onChange={(e) => setMethod(e.target.value as ManualMethod | "SPLIT")}
              >
                {METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
                <option value="SPLIT">Split (more than one method)</option>
              </NativeSelect>
            </div>
            {isSplit && (
              // Each way the money came in, adding up to the amount collected.
              <fieldset className="space-y-2 rounded-lg border border-border p-3">
                <legend className="px-1 text-sm font-medium text-foreground">Split payment</legend>
                {parts.map((part, i) => (
                  <div key={i} className="grid grid-cols-[7.5rem_1fr_2.5rem] items-end gap-2">
                    <div className="space-y-1">
                      <Label htmlFor={`split-method-${i}`} className="text-xs">
                        Part {i + 1}
                      </Label>
                      <NativeSelect
                        id={`split-method-${i}`}
                        value={part.method}
                        onChange={(e) => patchPart(i, { method: e.target.value as ManualMethod })}
                      >
                        {METHODS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`split-amount-${i}`} className="text-xs">
                        Amount (₹)
                      </Label>
                      <Input
                        id={`split-amount-${i}`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={part.amount}
                        onChange={(e) => setPartAmount(i, e.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="h-10 w-10 p-0"
                      aria-label={`Remove part ${i + 1}`}
                      disabled={parts.length <= 2}
                      onClick={() => setParts((all) => all.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    {part.method !== "CASH" && (
                      <Input
                        aria-label={`Part ${i + 1} reference`}
                        className="col-span-3"
                        placeholder={part.method === "UPI" ? "UPI reference (optional)" : "Bank reference (optional)"}
                        value={part.reference}
                        onChange={(e) => patchPart(i, { reference: e.target.value })}
                      />
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {parts.length < 4 && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setParts((all) => [...all, { method: "BANK_TRANSFER", amount: "", reference: "" }])
                      }
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      Add part
                    </Button>
                  )}
                  <p className={`text-xs ${partsOk ? "text-muted-foreground" : "text-danger"}`} role="status">
                    {collect <= 0
                      ? "Enter the amount above first."
                      : Math.abs(partsGap) < 0.01
                        ? `Adds up to ${rupees(collect)}.`
                        : partsGap > 0
                          ? `${rupees(partsGap)} still to assign of ${rupees(collect)}.`
                          : `${rupees(-partsGap)} more than the ${rupees(collect)} collected.`}
                  </p>
                </div>
              </fieldset>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="coupon-code">Coupon code (optional)</Label>
              <Input
                id="coupon-code"
                placeholder="DIWALI500"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              />
              {typedCode && !usableCoupon && (
                <p className="text-xs text-destructive">
                  {matchedCoupon
                    ? "That code is retired, expired or fully used."
                    : "No live coupon with that code."}
                </p>
              )}
              {usableCoupon && (
                <p className="text-xs text-muted-foreground">
                  {rupees(discount)} off: {rupees(payable)} to collect.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payer-name">Paid by</Label>
              <Input
                id="payer-name"
                placeholder="Who handed the money over"
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-note">Note</Label>
              <Input
                id="payment-note"
                placeholder="UPI ref, part payment, anything worth recording"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payment-proof">Photo (optional)</Label>
              {/* A screenshot of the UPI payment or a photo of the slip. Uploaded once the payment
                  is recorded, so a failed upload never undoes it. */}
              <input
                ref={proofInput}
                id="payment-proof"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                className="hidden"
                onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
              />
              {proofFile ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                  <span className="truncate text-foreground">{proofFile.name}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setProofFile(null);
                      // Without this the same file cannot be picked again.
                      if (proofInput.current) proofInput.current.value = "";
                    }}
                    className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label="Remove the photo"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => proofInput.current?.click()}
                  className="inline-flex min-h-10 w-full items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Paperclip className="h-4 w-4" aria-hidden />
                  Add a photo of the payment
                </button>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button type="button" variant="secondary" size="sm">
                  Cancel
                </Button>
              </DialogClose>
              <Button
                size="sm"
                disabled={!amount || !partsOk}
                onClick={() => {
                  const payments = isSplit
                    ? parts.map((part) => ({
                        method: part.method,
                        amount: round2(Number(part.amount)),
                        reference: part.reference.trim() || undefined,
                      }))
                    : undefined;
                  onConfirm({
                    // The largest part names the method of a split; the server does the same.
                    method: isSplit
                      ? [...payments!].sort((a, b) => b.amount - a.amount)[0].method
                      : (method as ManualMethod),
                    payments,
                    // The amount is the money that actually changed hands, so a discount comes
                    // off it rather than being recorded alongside the full price.
                    amount: usableCoupon ? payable : Number(amount),
                    payerName: payerName.trim() || undefined,
                    note: note.trim() || undefined,
                    couponCode: usableCoupon ? usableCoupon.code : undefined,
                    proofFile: proofFile ?? undefined,
                  });
                  setOpen(false);
                }}
              >
                Confirm paid
              </Button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
