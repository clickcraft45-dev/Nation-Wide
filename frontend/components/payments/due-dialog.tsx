"use client";

import { useState, type ReactNode } from "react";
import type { OrderDto } from "@nationwide/shared-types";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field";

/**
 * The day an unpaid order is to be settled by. The date is what the Payments page uses to flag an
 * order as overdue; the amount owed is not asked for here.
 */
export function DueDialog({
  trigger,
  order,
  onConfirm,
}: {
  trigger: ReactNode;
  order: OrderDto;
  onConfirm: (due: { dueDate: string | null }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(order.dueDate ? order.dueDate.slice(0, 10) : "");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <DialogContent
          title="Set the due"
          description={`Order ${order.shipments[0]?.internalTrackingNumber ?? order.id.slice(0, 8)}${order.customerName ? `, ${order.customerName}` : ""}`}
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="due-date">Due by</Label>
              <DateField id="due-date" title="Due by" value={date} onChange={setDate} clearable />
            </div>
            <div className="flex justify-end gap-2">
              <DialogClose asChild>
                <Button type="button" variant="secondary" size="sm">
                  Cancel
                </Button>
              </DialogClose>
              <Button
                size="sm"
                // An empty date clears one already set; with none set there is nothing to save.
                disabled={!date && !order.dueDate}
                onClick={() => {
                  onConfirm({ dueDate: date || null });
                  setOpen(false);
                }}
              >
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
