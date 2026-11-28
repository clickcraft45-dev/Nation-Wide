"use client";

import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { AddressBookDto, PickupRequestDto, SavedPickupAddressDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, FieldError } from "@/components/ui/input";
import { PincodeInput } from "@/components/ui/pincode-input";
import { SuggestionList } from "@/components/ui/suggestion-list";

type Form = {
  contactName: string;
  contactPhone: string;
  contactAltPhone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
};

const fromPickup = (p: PickupRequestDto): Form => ({
  contactName: p.pickupContactName ?? "",
  contactPhone: p.pickupContactPhone ?? "",
  contactAltPhone: p.pickupContactAltPhone ?? "",
  addressLine1: p.pickupAddressLine1 ?? "",
  addressLine2: p.pickupAddressLine2 ?? "",
  city: p.pickupCity ?? "",
  state: p.pickupState ?? "",
  postalCode: p.pickupPostalCode ?? "",
});

const fromSaved = (a: SavedPickupAddressDto): Form => ({
  contactName: a.contactName,
  contactPhone: a.contactPhone,
  contactAltPhone: a.contactAltPhone ?? "",
  addressLine1: a.addressLine1,
  addressLine2: a.addressLine2 ?? "",
  city: a.city,
  state: a.state,
  postalCode: a.postalCode,
});

const cells = (a: SavedPickupAddressDto) => [a.contactName, a.contactPhone, a.postalCode, a.city, a.addressLine1, a.addressLine2];

/**
 * The shipper's details on a warehouse drop-off, for the AWB: who they are, how to reach them and
 * where they are. A drop-off has no pickup address to read these from, so they are taken at the
 * counter. When nothing is on the drop-off yet, the customer's saved pickup address fills it in,
 * for staff to check and save.
 */
export function ShipperDetailsCard({
  pickup,
  onChange,
}: {
  pickup: PickupRequestDto;
  onChange: (updated: PickupRequestDto) => void;
}) {
  const onFile = Boolean(pickup.pickupAddressLine1?.trim());
  const [form, setForm] = useState<Form>(() => fromPickup(pickup));
  const [saved, setSaved] = useState<SavedPickupAddressDto[]>([]);
  const [filledFromSaved, setFilledFromSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // The customer's saved places: offered as they type, and used to fill a drop-off with nothing yet.
  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<AddressBookDto>(`/customers/${pickup.customerId}/address-book`)
      .then((book) => {
        if (cancelled) return;
        const places = book.pickupAddresses ?? (book.lastPickup ? [book.lastPickup] : []);
        setSaved(places);
        if (!onFile && places[0]) {
          setForm((f) => ({ ...fromSaved(places[0]), contactName: places[0].contactName || f.contactName }));
          setFilledFromSaved(true);
          setDirty(true);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // Once per drop-off: re-filling on every save would undo what staff typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickup.id]);

  const set = (key: keyof Form) => (v: string) => {
    setForm((f) => ({ ...f, [key]: v }));
    setDirty(true);
  };

  const apply = (a: SavedPickupAddressDto) => {
    setForm(fromSaved(a));
    setDirty(true);
  };

  const match = (q: string) => {
    const t = q.trim().toLowerCase();
    return saved.filter((a) => cells(a).some((v) => (v ?? "").toLowerCase().includes(t)));
  };

  async function save() {
    const missing = (
      [
        ["contactName", "contact name"],
        ["contactPhone", "phone"],
        ["addressLine1", "address"],
        ["postalCode", "PIN code"],
        ["city", "city"],
        ["state", "state"],
      ] as const
    ).find(([k]) => !form[k].trim());
    if (missing) return setError(`Enter the shipper's ${missing[1]}.`);
    setIsSaving(true);
    setError(null);
    try {
      const updated = await apiClient.patch<PickupRequestDto>(`/admin/pickup-requests/${pickup.id}/shipper-details`, {
        ...form,
        contactAltPhone: form.contactAltPhone.trim() || null,
        addressLine2: form.addressLine2.trim() || undefined,
      });
      onChange(updated);
      setDirty(false);
      setFilledFromSaved(false);
    } catch (err) {
      setError(errorMessage(err, "Couldn't save the shipper's details."));
    } finally {
      setIsSaving(false);
    }
  }

  const id = (k: keyof Form) => `shipper-${pickup.id}-${k}`;
  const text = (k: keyof Form, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={id(k)}>{label}</Label>
      <Input id={id(k)} value={form[k]} onChange={(e) => set(k)(e.target.value)} autoComplete="off" {...props} />
    </div>
  );

  return (
    <Card>
      <CardContent className="space-y-4 pt-5">
        <div>
          <h2 className="text-sm font-medium text-foreground">Shipper details</h2>
          <p className="text-xs text-muted-foreground">
            {filledFromSaved
              ? "Filled from their saved address. Check it with the shipper and save."
              : "For the AWB: who is sending, how to reach them and where they are."}
          </p>
        </div>

        <SuggestionList<SavedPickupAddressDto> inputId={id("contactName")} query={form.contactName} minChars={1} search={match} cells={cells} onPick={apply} />
        <SuggestionList<SavedPickupAddressDto> inputId={id("addressLine1")} query={form.addressLine1} minChars={2} search={match} cells={cells} onPick={apply} />

        <div className="grid gap-4 sm:grid-cols-2">
          {text("contactName", "Contact name")}
          {text("contactPhone", "Telephone", { type: "tel", inputMode: "tel" })}
          {text("contactAltPhone", "Alternate phone (optional)", { type: "tel", inputMode: "tel" })}
          {text("addressLine1", "Address 1")}
          {text("addressLine2", "Address 2 (optional)")}
          <div className="space-y-1.5">
            <Label htmlFor={id("postalCode")}>PIN code</Label>
            <PincodeInput
              id={id("postalCode")}
              value={form.postalCode}
              onChange={set("postalCode")}
              onResolved={({ city, district, state }) => {
                setForm((f) => ({ ...f, city: city || district || f.city, state: state || f.state }));
                setDirty(true);
              }}
            />
          </div>
          {text("city", "City")}
          {text("state", "State")}
          <div className="space-y-1.5">
            <Label htmlFor={`shipper-${pickup.id}-mobile`}>Mobile</Label>
            {/* The customer's own number, from their account: the AWB's mobile. */}
            <Input id={`shipper-${pickup.id}-mobile`} value={pickup.customerPhone} readOnly className="text-muted-foreground" />
          </div>
        </div>

        {error && <FieldError>{error}</FieldError>}
        <div className="flex items-center gap-3">
          <Button type="button" variant="secondary" size="lg" onClick={save} isLoading={isSaving} disabled={isSaving || !dirty}>
            {dirty ? "Save shipper details" : "Saved"}
          </Button>
          {!dirty && onFile && (
            <span className="inline-flex items-center gap-1 text-xs text-success">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
              On file
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
