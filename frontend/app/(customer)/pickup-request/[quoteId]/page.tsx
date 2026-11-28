"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, TicketPercent } from "lucide-react";
import {
  firstOpenPickupSlot,
  isPickupSlotOpen,
  localDateIso,
  type AddressBookDto,
  type PickupTimeSlot,
  type QuoteDto,
  type SavedItemDto,
} from "@nationwide/shared-types";
import type { CouponCheckDto, PickupRequestDto } from "@nationwide/shared-types";
import { apiClient, errorMessage, fieldErrors } from "@/lib/api-client";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, FieldError } from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field";
import { PincodeInput } from "@/components/ui/pincode-input";
import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import { MapPinField } from "@/components/ui/map-pin-picker";
import { googleMapsEnabled, type PickedAddress } from "@/lib/google-maps";
import { NativeSelect } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/page-state";
import {
  RecipientFields,
  emptyRecipient,
  recipientFrom,
  toRecipientPayload,
  validateRecipient,
  type RecipientErrors,
  type RecipientForm,
} from "@/components/quote/recipient-fields";
import { SavedRecipients } from "@/components/shipment/saved-recipients";
import {
  ItemsEditor,
  itemsFrom,
  toItemsPayload,
  validateItems,
  type ItemForm,
} from "@/components/shipment/items-editor";

const TIME_SLOTS = [
  { value: "09:00-12:00", label: "9:00 AM - 12:00 PM" },
  { value: "12:00-15:00", label: "12:00 PM - 3:00 PM" },
  { value: "15:00-18:00", label: "3:00 PM - 6:00 PM" },
];

function todayIso(): string {
  return localDateIso();
}

function maxPickupDateIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return localDateIso(d);
}

/**
 * The first day that can still be collected: today while a slot remains open, tomorrow once the
 * last one has closed. Offering a day with nothing left on it is just a dead end at the bottom
 * of the form.
 */
function earliestPickupDateIso(): string {
  const today = todayIso();
  if (firstOpenPickupSlot(today)) return today;
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return localDateIso(tomorrow);
}

interface FormErrors {
  couponCode?: string;
  pickupContactName?: string;
  pickupContactPhone?: string;
  pickupLocation?: string;
  pickupHouse?: string;
  pickupAddressLine1?: string;
  pickupCity?: string;
  pickupState?: string;
  pickupPostalCode?: string;
  pickupDate?: string;
  pickupTimeSlot?: string;
}

export default function PickupRequestPage() {
  const params = useParams<{ quoteId: string }>();
  const router = useRouter();

  const [quote, setQuote] = useState<QuoteDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dropAtWarehouse, setDropAtWarehouse] = useState(false);
  const [pickupContactName, setPickupContactName] = useState("");
  const [pickupContactPhone, setPickupContactPhone] = useState("");
  const [pickupContactAltPhone, setPickupContactAltPhone] = useState("");
  // House / flat / floor — what the map can't know. Put in front of the street line on submit.
  const [pickupHouse, setPickupHouse] = useState("");
  const [pickupAddressLine1, setPickupAddressLine1] = useState("");
  const [pickupAddressLine2, setPickupAddressLine2] = useState("");
  const [pickupCity, setPickupCity] = useState("");
  const [pickupState, setPickupState] = useState("");
  const [pickupPostalCode, setPickupPostalCode] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  // Defaults to the next slot that is actually still open, not 9am regardless of the clock.
  const [pickupTimeSlot, setPickupTimeSlot] = useState<string>(
    () => firstOpenPickupSlot(earliestPickupDateIso()) ?? TIME_SLOTS[0].value,
  );
  const [pickupInstructions, setPickupInstructions] = useState("");
  // The exact spot, from the map pin or a searched address — the partner navigates to it.
  const [pickupLocation, setPickupLocation] = useState<{ lat: number; lng: number } | null>(null);

  // The recipient is optional here — the partner confirms (or takes it down) at the door.
  const [addRecipient, setAddRecipient] = useState(false);
  const [recipient, setRecipient] = useState<RecipientForm>(emptyRecipient);
  const [recipientErrors, setRecipientErrors] = useState<RecipientErrors>({});
  const [savedRecipients, setSavedRecipients] = useState<AddressBookDto["recipients"]>([]);

  // What is in the parcel — required, and remembered for next time.
  const [items, setItems] = useState<ItemForm[]>(() => itemsFrom(null));
  const [savedItems, setSavedItems] = useState<SavedItemDto[]>([]);
  const [itemsError, setItemsError] = useState<string | null>(null);

  const [couponCode, setCouponCode] = useState("");
  // The code as the server last confirmed it, and what it takes off. Cleared as soon as the code
  // is edited, so the summary never shows a saving for a code that is not the one being sent.
  const [appliedCoupon, setAppliedCoupon] = useState<CouponCheckDto | null>(null);
  const [isCheckingCoupon, setIsCheckingCoupon] = useState(false);
  const [booked, setBooked] = useState<PickupRequestDto | null>(null);

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);

  const [errors, setErrors] = useState<FormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    Promise.all([
      apiClient.get<QuoteDto[]>("/quotes/me"),
      // A missing address book only means nothing is prefilled — never a reason to block booking.
      apiClient.get<AddressBookDto>("/customers/me/address-book").catch(() => null),
    ])
      .then(([quotes, book]) => {
        if (cancelled) return;
        const found = quotes.find((q) => q.id === params.quoteId);
        if (!found) {
          setLoadError("Quote not found.");
          return;
        }
        if (found.status !== "PENDING_PICKUP_REQUEST" && found.status !== "PICKUP_REQUESTED") {
          setLoadError("This quote isn't ready for a pickup request.");
          return;
        }
        setQuote(found);
        // Already entered on the quote — show it for review instead of asking again.
        if (found.destination.addressLine1) {
          setRecipient(recipientFrom(found.destination));
          setAddRecipient(true);
        }
        if (found.status === "PICKUP_REQUESTED") setSubmitted(true);
        if (found.items?.length) setItems(itemsFrom(found.items));
        if (book) {
          setSavedItems(book.savedItems);
          setSavedRecipients(book.recipients.filter((r) => r.country === found.destination.country));
          // Where they shipped from last time — shown filled in, and simply overwritten if it has
          // changed; whatever is submitted becomes next time's default.
          const last = book.lastPickup;
          if (last) {
            setPickupContactName(last.contactName);
            setPickupContactPhone(last.contactPhone);
            setPickupContactAltPhone(last.contactAltPhone ?? "");
            // Line 1 was saved as "house, street" (see fullLine1); split it back the same way.
            const [house, ...street] = last.addressLine1.split(", ");
            setPickupHouse(street.length ? house : "");
            setPickupAddressLine1(street.length ? street.join(", ") : house);
            setPickupAddressLine2(last.addressLine2 ?? "");
            setPickupCity(last.city);
            setPickupState(last.state);
            setPickupPostalCode(last.postalCode);
            if (last.latitude != null && last.longitude != null) {
              setPickupLocation({ lat: last.latitude, lng: last.longitude });
            }
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(errorMessage(err, "Failed to load your quote."));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [params.quoteId]);

  // Back to wherever the customer came from; a direct link (no history) lands on the quote.
  function goBack() {
    if (window.history.length > 1) router.back();
    else router.push(quote ? `/quotes/${quote.id}` : "/quotes");
  }

  /** A searched address or a dropped pin: fill the address and remember the exact spot. */
  function applyPicked(picked: PickedAddress) {
    if (picked.addressLine1) setPickupAddressLine1(picked.addressLine1);
    if (picked.city) setPickupCity(picked.city);
    if (picked.state) setPickupState(picked.state);
    // The PIN field then verifies it against India Post, exactly like a typed one.
    if (/^\d{6}$/.test(picked.postalCode)) setPickupPostalCode(picked.postalCode);
    if (picked.latitude != null && picked.longitude != null) {
      setPickupLocation({ lat: picked.latitude, lng: picked.longitude });
    }
  }

  function fullLine1(): string {
    return [pickupHouse.trim(), pickupAddressLine1.trim()].filter(Boolean).join(", ");
  }

  // Mirrors CreatePickupRequestDto's own limits. Checking them here is not duplication for its
  // own sake: without it the only feedback on a too-long value is a round trip that comes back
  // as a banner at the bottom of a long form, which is what this page used to do.
  function validate(): boolean {
    const next: FormErrors = {};
    if (!pickupContactName.trim()) {
      next.pickupContactName = "Enter a contact name.";
    } else if (pickupContactName.trim().length > 120) {
      next.pickupContactName = "Keep the name under 120 characters.";
    }

    const phone = pickupContactPhone.trim();
    if (!phone) {
      next.pickupContactPhone = "Enter a contact number.";
    } else if (!/^[+\d][\d\s-]*$/.test(phone)) {
      next.pickupContactPhone = "Use digits only, with an optional leading +.";
    } else if (phone.replace(/\D/g, "").length < 10 || phone.length > 20) {
      // 20 is the DTO's own ceiling; 10 is the shortest number that can actually be dialled.
      next.pickupContactPhone = "Enter a valid phone number of 10 to 20 digits.";
    }

    if (!dropAtWarehouse) {
      // The partner navigates to the pin, so it is required whenever the map is available.
      if (googleMapsEnabled() && !pickupLocation) {
        next.pickupLocation = "Select your pickup location on the map.";
      }
      if (!pickupHouse.trim()) next.pickupHouse = "Enter your house / flat number.";
      if (!pickupAddressLine1.trim()) {
        next.pickupAddressLine1 = "Enter your pickup address.";
      } else if (fullLine1().length > 200) {
        next.pickupAddressLine1 = "Keep the address under 200 characters.";
      }
      if (!pickupCity.trim()) next.pickupCity = "Enter a city.";
      if (!pickupState.trim()) next.pickupState = "Enter a state.";
      if (!pickupPostalCode.trim()) {
        next.pickupPostalCode = "Enter a postal code.";
      } else if (!/^\d{6}$/.test(pickupPostalCode.trim())) {
        next.pickupPostalCode = "An Indian PIN code is 6 digits.";
      }
      if (!pickupDate) {
        next.pickupDate = "Choose a pickup date.";
      } else if (pickupDate < earliestPickupDateIso() || pickupDate > maxPickupDateIso()) {
        next.pickupDate = "Pickup must be scheduled within the next 7 days.";
      }
      if (!pickupTimeSlot) {
        next.pickupTimeSlot = "Choose a time slot.";
      } else if (
        pickupDate &&
        !isPickupSlotOpen(pickupTimeSlot as PickupTimeSlot, pickupDate)
      ) {
        // Caught on submit too, not just in the dropdown: a form left open through lunch would
        // otherwise still post the morning slot.
        next.pickupTimeSlot = "That slot has closed. Choose a later one.";
      }
    }
    const nextRecipientErrors = addRecipient ? validateRecipient(recipient) : {};
    const nextItemsError = validateItems(items, quote?.packages?.length ?? 1);
    const nextTermsError = acceptedTerms
      ? null
      : "You must accept the Terms and Conditions of Carriage to book a pickup.";
    setErrors(next);
    setRecipientErrors(nextRecipientErrors);
    setItemsError(nextItemsError);
    setTermsError(nextTermsError);
    return (
      Object.keys(next).length === 0 &&
      Object.keys(nextRecipientErrors).length === 0 &&
      !nextItemsError &&
      !nextTermsError
    );
  }

  /**
   * Put the cursor on the first thing that is wrong.
   *
   * The form is taller than a phone screen, so a message rendered next to a field near the top
   * is off-screen from the submit button — which is the whole complaint about the old behaviour.
   * The inputs already carry aria-invalid, so the first one in document order IS the first
   * error; no per-field refs needed. Deferred a frame so React has committed the new errors.
   */
  function focusFirstError() {
    requestAnimationFrame(() => {
      const first = document.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.scrollIntoView({ behavior: "smooth", block: "center" });
      first?.focus({ preventScroll: true });
    });
  }

  async function handleSubmit(e: React.SubmitEvent) {
    e.preventDefault();
    if (!quote) return;
    setSubmitError(null);
    if (!validate()) {
      focusFirstError();
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await apiClient.post<PickupRequestDto>("/pickup-requests", {
        quoteId: quote.id,
        dropAtWarehouse,
        acceptedTerms,
        couponCode: couponCode.trim() || undefined,
        pickupContactName: pickupContactName.trim(),
        pickupContactPhone: pickupContactPhone.trim(),
        pickupContactAltPhone: pickupContactAltPhone.trim() || undefined,
        // A warehouse drop-off has no pickup address — sending blanks is what the server used to
        // reject with "pickupAddressLine1 must be longer than or equal to 1 characters".
        ...(dropAtWarehouse
          ? {}
          : {
              pickupAddressLine1: fullLine1(),
              pickupAddressLine2: pickupAddressLine2.trim() || undefined,
              pickupCity: pickupCity.trim(),
              pickupState: pickupState.trim(),
              pickupPostalCode: pickupPostalCode.trim(),
              pickupDate,
              pickupTimeSlot,
              pickupInstructions: pickupInstructions.trim() || undefined,
              // The pin, when they set one — the partner navigates straight to it.
              ...(pickupLocation
                ? { pickupLatitude: pickupLocation.lat, pickupLongitude: pickupLocation.lng }
                : {}),
            }),
        recipient: addRecipient ? toRecipientPayload(recipient) : undefined,
        items: toItemsPayload(items, quote?.packages?.length ?? 1),
      });
      setBooked(created);
      setSubmitted(true);
    } catch (err) {
      // Say what was actually wrong. The server rejects per field ("pickupContactPhone must be
      // shorter than or equal to 20 characters"), so those go under the inputs that caused them
      // and the banner keeps the summary — a bare "please try again" left the user re-submitting
      // the same bad value with nothing to change.
      const serverFields = fieldErrors(err);
      // A refused code is thrown whole ("Unknown coupon code: X"), not per-field, so it would
      // otherwise land in the banner at the bottom with nothing pointing at the input.
      const message = errorMessage(err, "");
      if (/coupon/i.test(message)) {
        serverFields.couponCode = message;
      }
      if (Object.keys(serverFields).length > 0) {
        setErrors((current) => ({ ...current, ...serverFields }));
        focusFirstError();
      }
      setSubmitError(
        errorMessage(err, "We couldn't submit your pickup request. Please try again."),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  // What the parcel costs before any discount: the chosen carrier's price, or the staff quote.
  // Zero when the route is priced at the door.
  const basePrice = quote ? (quote.selectedOption?.finalPrice ?? quote.quotedAmount ?? 0) : 0;
  const currency = quote?.selectedOption?.currency ?? quote?.quotedCurrency ?? "INR";
  const money = (n: number) =>
    `${currency === "INR" ? "₹" : `${currency} `}${Math.round(n).toLocaleString("en-IN")}`;

  async function applyCoupon() {
    const code = couponCode.trim();
    if (!code) return;
    setIsCheckingCoupon(true);
    setErrors((current) => ({ ...current, couponCode: undefined }));
    try {
      const result = await apiClient.get<CouponCheckDto>(
        `/coupons/check?code=${encodeURIComponent(code)}&amount=${basePrice}`,
      );
      setAppliedCoupon(result);
    } catch (err) {
      setAppliedCoupon(null);
      setErrors((current) => ({
        ...current,
        couponCode: errorMessage(err, "That code could not be checked. Try again."),
      }));
    } finally {
      setIsCheckingCoupon(false);
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto max-w-md space-y-4 px-4 py-8">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (loadError || !quote) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <ErrorState message={loadError ?? "Something went wrong."} />
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success-bg text-success">
          <CheckCircle2 className="h-7 w-7" aria-hidden />
        </div>
        <h1 className="text-xl font-semibold text-foreground">
          Your pickup request has been received successfully.
        </h1>
        <p className="text-sm text-muted-foreground">
          {dropAtWarehouse
            ? "Bring your parcel to our warehouse. Our team will weigh it, take payment and ship it."
            : "Our pickup partner will contact you shortly to collect your parcel."}
        </p>
        {booked?.discountAmount ? (
          <div className="glass w-full space-y-2 rounded-2xl p-4 text-left text-sm">
            {booked.estimatedPrice > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Shipping price</span>
                <span className="tabular-nums line-through">{money(booked.estimatedPrice)}</span>
              </div>
            )}
            <div className="flex justify-between text-muted-foreground">
              <span>Coupon {booked.couponCode}</span>
              <span className="tabular-nums">−{money(booked.discountAmount)}</span>
            </div>
            {booked.estimatedPrice > 0 && (
              <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-foreground">
                <span>You pay at {dropAtWarehouse ? "drop-off" : "pickup"}</span>
                <span className="tabular-nums">{money(booked.payableAmount)}</span>
              </div>
            )}
            <p className="font-medium text-success">
              You saved {money(booked.discountAmount)}
              {booked.estimatedPrice > 0 ? "" : " on the price set when your parcel is weighed"}.
            </p>
          </div>
        ) : null}
        <Button size="lg" onClick={() => router.push(`/quotes/${quote.id}`)}>
          Track this request
        </Button>
      </div>
    );
  }

  const shippingTo = [quote.destination.city, quote.destination.country].filter(Boolean).join(", ");

  return (
    <div className="mx-auto max-w-md space-y-6 px-4 py-8">
      <button
        type="button"
        onClick={goBack}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back
      </button>

      <div>
        <h1 className="text-xl font-semibold text-foreground">Schedule your pickup</h1>
        <p className="text-sm text-muted-foreground">
          Shipping to {shippingTo}. Tell us where to collect your parcel.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <Card>
          <CardHeader>
            <CardTitle>Pickup Contact</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="contact-name">Contact Name</Label>
              <Input
                id="contact-name"
                value={pickupContactName}
                onChange={(e) => setPickupContactName(e.target.value)}
                error={Boolean(errors.pickupContactName)}
              />
              {errors.pickupContactName && <FieldError>{errors.pickupContactName}</FieldError>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-phone">Contact Number</Label>
              <Input
                id="contact-phone"
                type="tel"
                value={pickupContactPhone}
                onChange={(e) => setPickupContactPhone(e.target.value)}
                error={Boolean(errors.pickupContactPhone)}
              />
              {errors.pickupContactPhone && <FieldError>{errors.pickupContactPhone}</FieldError>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-alt-phone">Alternate number (optional)</Label>
              <Input
                id="contact-alt-phone"
                type="tel"
                value={pickupContactAltPhone}
                onChange={(e) => setPickupContactAltPhone(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4 pt-5">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={dropAtWarehouse}
                onChange={(e) => setDropAtWarehouse(e.target.checked)}
              />
              I&apos;ll drop the parcel at the warehouse instead
            </label>

            {!dropAtWarehouse && (
              <>
                <div className="space-y-2" aria-invalid={Boolean(errors.pickupLocation)} tabIndex={-1}>
                  <Label>Pickup Location</Label>
                  <MapPinField value={pickupLocation} onChange={applyPicked} />
                  {errors.pickupLocation && <FieldError>{errors.pickupLocation}</FieldError>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="house">House / Flat / Floor No.</Label>
                  <Input
                    id="house"
                    placeholder="e.g. Flat 402, 4th Floor, Sai Residency"
                    value={pickupHouse}
                    onChange={(e) => setPickupHouse(e.target.value)}
                    error={Boolean(errors.pickupHouse)}
                  />
                  {errors.pickupHouse && <FieldError>{errors.pickupHouse}</FieldError>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="address-1">Street / Area</Label>
                  <AddressAutocomplete
                    id="address-1"
                    placeholder="Filled from the map, or search / type it"
                    value={pickupAddressLine1}
                    onChange={setPickupAddressLine1}
                    onSelect={applyPicked}
                    regionCodes={["in"]}
                    error={Boolean(errors.pickupAddressLine1)}
                  />
                  {errors.pickupAddressLine1 && <FieldError>{errors.pickupAddressLine1}</FieldError>}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="address-2">Nearby Landmark (optional)</Label>
                  <Input
                    id="address-2"
                    value={pickupAddressLine2}
                    onChange={(e) => setPickupAddressLine2(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="city">City</Label>
                    <Input
                      id="city"
                      value={pickupCity}
                      onChange={(e) => setPickupCity(e.target.value)}
                      error={Boolean(errors.pickupCity)}
                    />
                    {errors.pickupCity && <FieldError>{errors.pickupCity}</FieldError>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="state">State</Label>
                    <Input
                      id="state"
                      value={pickupState}
                      onChange={(e) => setPickupState(e.target.value)}
                      error={Boolean(errors.pickupState)}
                    />
                    {errors.pickupState && <FieldError>{errors.pickupState}</FieldError>}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="postal-code">PIN Code</Label>
                  {/* Verified against India Post; a hit fills City/State so the address and the
                      PIN the partner drives to can't disagree. */}
                  <PincodeInput
                    id="postal-code"
                    value={pickupPostalCode}
                    onChange={setPickupPostalCode}
                    onResolved={({ city, district, state }) => {
                      // The PIN wins over a city/state typed before it — it is where the partner
                      // actually drives. Fires only when the PIN changes, so a later edit sticks.
                      setPickupCity((prev) => city || district || prev);
                      setPickupState((prev) => state || prev);
                    }}
                    error={Boolean(errors.pickupPostalCode)}
                  />
                  {errors.pickupPostalCode && <FieldError>{errors.pickupPostalCode}</FieldError>}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="pickup-date">Pickup Date</Label>
                    <DateField
                      id="pickup-date"
                      title="Pickup date"
                      subtitle="When should we collect it?"
                      min={earliestPickupDateIso()}
                      max={maxPickupDateIso()}
                      value={pickupDate}
                      onChange={setPickupDate}
                      error={Boolean(errors.pickupDate)}
                    />
                    {errors.pickupDate && <FieldError>{errors.pickupDate}</FieldError>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pickup-slot">Time Slot</Label>
                    <NativeSelect
                      id="pickup-slot"
                      value={pickupTimeSlot}
                      onChange={(e) => setPickupTimeSlot(e.target.value)}
                    >
                      {TIME_SLOTS.map((slot) => {
                        // A window that has already ended can't be collected in — shown, but
                        // not choosable, so it's clear the slot exists and today's has gone.
                        const closed =
                          pickupDate !== "" &&
                          !isPickupSlotOpen(slot.value as PickupTimeSlot, pickupDate);
                        return (
                          <option key={slot.value} value={slot.value} disabled={closed}>
                            {slot.label}
                            {closed ? ": closed for today" : ""}
                          </option>
                        );
                      })}
                    </NativeSelect>
                    {errors.pickupTimeSlot && <FieldError>{errors.pickupTimeSlot}</FieldError>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="instructions">Pickup Instructions (optional)</Label>
                  <Input
                    id="instructions"
                    placeholder="e.g. Ring the bell / Call before arriving"
                    value={pickupInstructions}
                    onChange={(e) => setPickupInstructions(e.target.value)}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recipient (delivery address)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={addRecipient}
                onChange={(e) => setAddRecipient(e.target.checked)}
              />
              <span>
                Add the recipient&apos;s address now
                <span className="block text-xs text-muted-foreground">
                  Optional: our pickup partner will take it down and confirm it with you at pickup.
                </span>
              </span>
            </label>
            {addRecipient && (
              <SavedRecipients
                recipients={savedRecipients}
                onPick={(r) => {
                  setRecipient(recipientFrom(r));
                  // Their usual goods come back with the address; still editable.
                  if (r.lastItems?.length) setItems(itemsFrom(r.lastItems));
                }}
              />
            )}
            {addRecipient && (
              <RecipientFields
                value={recipient}
                onChange={setRecipient}
                errors={recipientErrors}
                isIndia={quote.destination.country === "India"}
                country={quote.destination.country}
                idPrefix="recipient"
                // Typing someone shipped to before fills their details and usual goods.
                saved={savedRecipients}
                onPickSaved={(r) => {
                  setRecipient(recipientFrom(r));
                  if (r.lastItems?.length) setItems(itemsFrom(r.lastItems));
                }}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What&apos;s inside</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-xs text-muted-foreground">
              Carriers need the contents and their value for customs. Items you ship are saved for
              next time.
            </p>
            {/* aria-invalid lets focusFirstError scroll here like any other field. */}
            <div aria-invalid={Boolean(itemsError)} tabIndex={-1}>
              <ItemsEditor
                boxCount={quote?.packages?.length ?? 1}
                value={items}
                onChange={(next) => {
                  setItems(next);
                  setItemsError(null);
                }}
                savedItems={savedItems}
                onSavedItemsChange={setSavedItems}
                libraryBase="/customers/me"
                error={itemsError}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Discount code</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="coupon-code" className="sr-only">
                Discount code
              </Label>
              <div className="flex gap-2">
                <Input
                  id="coupon-code"
                  placeholder="Enter a code, if you have one"
                  value={couponCode}
                  onChange={(e) => {
                    setCouponCode(e.target.value.toUpperCase());
                    setAppliedCoupon(null);
                    if (errors.couponCode) setErrors((current) => ({ ...current, couponCode: undefined }));
                  }}
                  onKeyDown={(e) => {
                    // Enter applies the code rather than submitting the whole booking.
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void applyCoupon();
                    }
                  }}
                  autoCapitalize="characters"
                  autoComplete="off"
                  error={Boolean(errors.couponCode)}
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={applyCoupon}
                  isLoading={isCheckingCoupon}
                  disabled={!couponCode.trim() || appliedCoupon?.code === couponCode.trim()}
                >
                  {appliedCoupon?.code === couponCode.trim() ? "Applied" : "Apply"}
                </Button>
              </div>
              {errors.couponCode ? (
                <FieldError>{errors.couponCode}</FieldError>
              ) : (
                !appliedCoupon && (
                  <p className="text-xs text-muted-foreground">
                    Optional. The discount comes off what you pay at pickup.
                  </p>
                )
              )}
            </div>

            {(basePrice > 0 || appliedCoupon) && (
              <div className="space-y-2 rounded-xl border border-border p-3 text-sm" aria-live="polite">
                {basePrice > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Shipping price</span>
                    <span className={appliedCoupon ? "tabular-nums line-through" : "tabular-nums"}>
                      {money(basePrice)}
                    </span>
                  </div>
                )}
                {appliedCoupon && (
                  <div className="flex justify-between text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <TicketPercent className="h-4 w-4" aria-hidden />
                      Coupon {appliedCoupon.code}
                    </span>
                    <span className="tabular-nums">−{money(appliedCoupon.discountAmount)}</span>
                  </div>
                )}
                {basePrice > 0 && (
                  <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-foreground">
                    <span>You pay</span>
                    <span className="tabular-nums">
                      {money(Math.max(0, basePrice - (appliedCoupon?.discountAmount ?? 0)))}
                    </span>
                  </div>
                )}
                {appliedCoupon && (
                  <p className="font-medium text-success">
                    You save {money(appliedCoupon.discountAmount)}
                    {basePrice > 0 ? "" : " on the price set when your parcel is weighed"}.
                  </p>
                )}
                {basePrice > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Final price is confirmed when the partner weighs your parcel.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <div aria-invalid={Boolean(termsError)} tabIndex={-1}>
          <label className="flex items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={acceptedTerms}
              onChange={(e) => {
                setAcceptedTerms(e.target.checked);
                setTermsError(null);
              }}
            />
            <span>
              I agree to the Terms and Conditions of Carriage —{" "}
              <Link href="/terms" target="_blank" className="font-medium text-primary underline">
                click here to read them
              </Link>
              .
            </span>
          </label>
          {termsError && <FieldError>{termsError}</FieldError>}
        </div>

        {submitError && <FieldError>{submitError}</FieldError>}

        <Button type="submit" size="lg" className="w-full" isLoading={isSubmitting}>
          Submit Pickup Request
        </Button>
      </form>
    </div>
  );
}
