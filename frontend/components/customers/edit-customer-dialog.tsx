"use client";

import { useState, type ReactNode } from "react";
import type { CustomerDto } from "@nationwide/shared-types";
import { apiClient, ApiError } from "@/lib/api-client";
import { useToast } from "@/components/ui/toast";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label, FieldError } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { isValidE164 } from "@/lib/dial-codes";

export function EditCustomerDialog({
  trigger,
  customer,
  onUpdated,
}: {
  trigger: ReactNode;
  customer: CustomerDto;
  onUpdated: (customer: CustomerDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone);
  const [alternatePhone, setAlternatePhone] = useState(customer.alternatePhone ?? "");
  const [email, setEmail] = useState(customer.email ?? "");
  const [address, setAddress] = useState(customer.address ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { showToast } = useToast();

  async function handleSubmit(e: React.SubmitEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    if (!isValidE164(phone)) {
      setError("Phone must be in E.164 format, e.g. +919876543210.");
      return;
    }
    if (alternatePhone && !isValidE164(alternatePhone)) {
      setError("Alternate phone must be in E.164 format, e.g. +919876543210.");
      return;
    }
    setError(null);
    setIsSubmitting(true);
    try {
      const updated = await apiClient.patch<CustomerDto>(`/customers/${customer.id}`, {
        name: name.trim(),
        phone: phone.trim(),
        // Null clears a number that was removed.
        alternatePhone: alternatePhone.trim() || null,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
      });
      showToast({ variant: "success", title: "Customer updated" });
      onUpdated(updated);
      setOpen(false);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? "A customer with this phone number already exists."
          : "Failed to update the customer.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <DialogContent title="Edit customer">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-name">Name</Label>
              <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-phone">Phone</Label>
              <PhoneInput id="edit-phone" value={phone} onChange={setPhone} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-alt-phone">Alternate phone (optional)</Label>
              <PhoneInput id="edit-alt-phone" value={alternatePhone} onChange={setAlternatePhone} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-email">Email</Label>
              <Input
                id="edit-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-address">Address</Label>
              <Input
                id="edit-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            {error && <FieldError>{error}</FieldError>}

            <div className="flex justify-end gap-2 pt-2">
              <DialogClose asChild>
                <Button type="button" variant="secondary" size="sm">
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" size="sm" isLoading={isSubmitting}>
                Save changes
              </Button>
            </div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
