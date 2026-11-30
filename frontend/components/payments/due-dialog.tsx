"use client";

import { useState, type ReactNode } from "react";
import type { OrderDto } from "@nationwide/shared-types";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field";

/**
 * What an unpaid order still owes, and the day it is to be settled by. The date is what the
 * Payments page uses to flag an order as overdue.
 */
export function DueDialog({
  trigger,
  order,
  onConfirm,
}: {
  trigger: ReactNode;
  order: OrderDto;
  onConfirm: (due: { dueAmount?: number; dueDate: string | null }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(order.dueAmount?.toString() ?? "");
  const [date, setDate] = useState(order.dueDate ? order.dueDate.slice(0, 10) : "");

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <DialogContent
          title="Set the due"
          description={`Order ${order.id.slice(0, 8)}${order.customerName ? `, ${order.customerName}` : ""}`}
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="due-amount">Amount due (₹)</Label>
              <Input
                id="due-amount"
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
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
                disabled={!amount && !date}
                onClick={() => {
                  onConfirm({
                    dueAmount: amount ? Number(amount) : undefined,
                    dueDate: date || null,
                  });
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
