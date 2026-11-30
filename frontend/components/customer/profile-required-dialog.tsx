"use client";

import { useEffect, useState, type FormEvent } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { UserRoundPen } from "lucide-react";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Label, FieldError } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { isValidE164 } from "@/lib/dial-codes";

const MIN_ADDRESS = 10;

/** A phone is real when it is a full international number, not the "google:<id>" placeholder. */
export function hasRealPhone(phone: string | null | undefined): boolean {
  return Boolean(phone && isValidE164(phone));
}

/**
 * However an account was made (Google, email, or by staff with only a name), the portal asks for
 * what is missing before anything else: a mobile number the pickup partner can call and WhatsApp
 * updates go to, and an address for the invoice and the shipper on the AWB. Only the missing parts
 * are asked for, and it keeps asking until they are given.
 */
export function ProfileRequiredDialog() {
  const [open, setOpen] = useState(false);
  const [needPhone, setNeedPhone] = useState(false);
  const [needAddress, setNeedAddress] = useState(false);
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [errors, setErrors] = useState<{ phone?: string; address?: string; form?: string }>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<{ phone: string | null; address: string | null }>("/customers/me")
      .then((me) => {
        if (cancelled) return;
        const phoneMissing = !hasRealPhone(me.phone);
        const addressMissing = !(me.address ?? "").trim();
        setNeedPhone(phoneMissing);
        setNeedAddress(addressMissing);
        setOpen(phoneMissing || addressMissing);
      })
      // If the profile can't be read, don't block the portal over it.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    const problems: typeof errors = {};
    if (needPhone && !hasRealPhone(phone)) problems.phone = "Enter your full mobile number.";
    if (needAddress && address.trim().length < MIN_ADDRESS) {
      problems.address = "Enter your full address: house or flat, street, city and PIN code.";
    }
    setErrors(problems);
    if (Object.keys(problems).length) return;

    setIsSaving(true);
    try {
      await apiClient.patch("/customers/me", {
        ...(needPhone ? { phone } : {}),
        ...(needAddress ? { address: address.trim() } : {}),
      });
      setOpen(false);
    } catch (err) {
      setErrors({ form: errorMessage(err, "Couldn't save your details. Please try again.") });
    } finally {
      setIsSaving(false);
    }
  }

  const title =
    needPhone && needAddress ? "Complete your profile" : needPhone ? "Add your mobile number" : "Add your address";

  return (
    <RadixDialog.Root open={open}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[3px]" />
        <RadixDialog.Content
          // Required: Escape and clicks outside do not dismiss it.
          onEscapeKeyDown={(e) => e.preventDefault()}
          onPointerDownOutside={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          className="glass-raised fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-6 focus:outline-none"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <UserRoundPen className="h-5 w-5" aria-hidden />
          </div>
          <RadixDialog.Title className="mt-4 text-base font-semibold text-foreground">{title}</RadixDialog.Title>
          <RadixDialog.Description className="mt-1 text-sm text-muted-foreground">
            {needPhone && "Our pickup partner calls this number before collecting your parcel, and we send updates to it on WhatsApp. "}
            {needAddress && "Your address goes on your invoices and on the shipping label as the sender."}
          </RadixDialog.Description>

          <form onSubmit={save} className="mt-5 space-y-4" noValidate>
            {needPhone && (
              <div className="space-y-1.5">
                <Label htmlFor="required-phone">Mobile number</Label>
                <PhoneInput
                  id="required-phone"
                  value={phone}
                  onChange={(v) => {
                    setPhone(v);
                    if (errors.phone) setErrors((x) => ({ ...x, phone: undefined }));
                  }}
                  error={Boolean(errors.phone)}
                  disabled={isSaving}
                />
                {errors.phone && <FieldError>{errors.phone}</FieldError>}
              </div>
            )}
            {needAddress && (
              <div className="space-y-1.5">
                <Label htmlFor="required-address">Address</Label>
                <textarea
                  id="required-address"
                  rows={3}
                  value={address}
                  maxLength={500}
                  disabled={isSaving}
                  autoComplete="street-address"
                  onChange={(e) => {
                    setAddress(e.target.value);
                    if (errors.address) setErrors((x) => ({ ...x, address: undefined }));
                  }}
                  aria-invalid={Boolean(errors.address) || undefined}
                  placeholder="House / flat, street, area, city, PIN code"
                  className="block w-full resize-none rounded-xl border border-border bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-danger sm:text-sm"
                />
                {errors.address && <FieldError>{errors.address}</FieldError>}
              </div>
            )}
            {errors.form && <FieldError>{errors.form}</FieldError>}
            <Button type="submit" className="w-full" isLoading={isSaving} disabled={isSaving}>
              Save and continue
            </Button>
          </form>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
