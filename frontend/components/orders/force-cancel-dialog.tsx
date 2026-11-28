"use client";

import { useState, type ReactNode } from "react";
import type { OrderDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** What was paid on the order and not already refunded: the most that can go back now. */
export function refundableOf(order: Pick<OrderDto, "paidAt" | "paidAmount" | "refundedAmount">): number {
  return order.paidAt ? round2(Math.max(0, (order.paidAmount ?? 0) - (order.refundedAmount ?? 0))) : 0;
}

/**
 * Cancelling after the AWB, even with the parcel in transit, which only an admin may do. The admin
 * says why and how much of what was paid goes back; the rest is kept as the cancellation charge,
 * and the customer gets a cancellation receipt showing all three.
 */
export function ForceCancelDialog({
  order,
  trigger,
  onDone,
}: {
  order: OrderDto;
  trigger: ReactNode;
  onDone: () => void;
}) {
  const { showToast } = useToast();
  const paid = refundableOf(order);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [refund, setRefund] = useState(String(paid));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const refundNum = Number(refund);
  const kept = round2(paid - (Number.isFinite(refundNum) ? refundNum : 0));

  async function confirm() {
    if (reason.trim().length < 3) return setError("Say why the order is being cancelled.");
    if (!(refundNum >= 0) || refund.trim() === "") return setError("Enter the refund amount (0 if none).");
    if (refundNum > paid) return setError(`The refund cannot be more than the ${rupees(paid)} paid.`);
    setIsSaving(true);
    setError(null);
    try {
      await apiClient.post(`/admin/orders/${order.id}/force-cancel`, {
        reason: reason.trim(),
        refundAmount: round2(refundNum),
      });
      showToast({ variant: "success", title: "Order cancelled", description: "The cancellation receipt is on the GST Invoices page." });
      setOpen(false);
      onDone();
    } catch (err) {
      setError(errorMessage(err, "Couldn't cancel this order."));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setReason("");
          setRefund(String(paid));
          setError(null);
        }
        setOpen(next);
      }}
    >
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <DialogContent
          title="Cancel this order in transit"
          description="The AWB stays with the carrier: arrange the return with them. This records the cancellation and the refund."
        >
          <div className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <Label htmlFor="force-cancel-reason">Reason</Label>
              <Input
                id="force-cancel-reason"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Customer recalled the parcel"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="force-cancel-refund">Refund to the customer (₹)</Label>
              <Input
                id="force-cancel-refund"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={refund}
                onChange={(e) => setRefund(e.target.value)}
                disabled={paid === 0}
              />
              <p className="text-xs text-muted-foreground">
                {paid === 0
                  ? "Nothing was paid on this order, so there is nothing to refund."
                  : `Paid ${rupees(paid)} · refund ${rupees(Math.max(0, refundNum || 0))} · kept as cancellation charges ${rupees(Math.max(0, kept))}`}
              </p>
            </div>
            {error && <FieldError>{error}</FieldError>}
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button type="button" variant="secondary" size="sm" disabled={isSaving}>
                  Keep order
                </Button>
              </DialogClose>
              <Button type="button" variant="danger" size="sm" onClick={confirm} isLoading={isSaving}>
                Cancel order
              </Button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
