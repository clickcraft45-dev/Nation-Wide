"use client";

import { useId, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { SavedRecipientDto } from "@nationwide/shared-types";
import { Input, Label, FieldError } from "@/components/ui/input";
import { PincodeInput } from "@/components/ui/pincode-input";
import { PostalCodeInput } from "@/components/ui/postal-code-input";
import { AddressAutocomplete } from "@/components/ui/address-autocomplete";

/**
 * The recipient's delivery address. One component for the three places it is taken down: the
 * quote's details step, the pickup-request page, and the partner's verification at the door.
 */
export interface RecipientForm {
  name: string;
  phone: string;
  /** A second number to try; optional. */
  alternatePhone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
}

export type RecipientErrors = Partial<Record<keyof RecipientForm, string>>;

export const emptyRecipient: RecipientForm = {
  name: "",
  phone: "",
  alternatePhone: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  postalCode: "",
};

/** Prefill from whatever is already on record; missing parts stay blank. */
export function recipientFrom(
  saved: Partial<Record<keyof RecipientForm, string | null>> | null | undefined,
): RecipientForm {
  return {
    name: saved?.name ?? "",
    phone: saved?.phone ?? "",
    alternatePhone: saved?.alternatePhone ?? "",
    addressLine1: saved?.addressLine1 ?? "",
    addressLine2: saved?.addressLine2 ?? "",
    city: saved?.city ?? "",
    state: saved?.state ?? "",
    postalCode: saved?.postalCode ?? "",
  };
}

/** Nothing typed at all: where the recipient is optional, that means "add it later". */
export function isRecipientBlank(value: RecipientForm): boolean {
  return Object.values(value).every((v) => !v.trim());
}

// Mirrors RecipientAddressDto's limits so a bad value is caught next to its field.
export function validateRecipient(value: RecipientForm): RecipientErrors {
  const errors: RecipientErrors = {};
  if (!value.name.trim()) errors.name = "Enter the recipient's name.";
  const phone = value.phone.trim();
  if (!phone) {
    errors.phone = "Enter the recipient's phone number.";
  } else if (!/^[+\d][\d\s-]*$/.test(phone) || phone.length > 20) {
    errors.phone = "Use digits only, with an optional leading +.";
  }
  const alt = value.alternatePhone.trim();
  if (alt && (!/^[+\d][\d\s-]*$/.test(alt) || alt.length > 20)) {
    errors.alternatePhone = "Use digits only, with an optional leading +.";
  }
  if (!value.addressLine1.trim()) errors.addressLine1 = "Enter the delivery address.";
  if (!value.city.trim()) errors.city = "Enter a city.";
  if (!value.state.trim()) errors.state = "Enter a state or region.";
  if (!value.postalCode.trim()) errors.postalCode = "Enter a postal code.";
  return errors;
}

export function toRecipientPayload(value: RecipientForm) {
  return {
    name: value.name.trim(),
    phone: value.phone.trim(),
    alternatePhone: value.alternatePhone.trim() || undefined,
    addressLine1: value.addressLine1.trim(),
    addressLine2: value.addressLine2.trim() || undefined,
    city: value.city.trim(),
    state: value.state.trim(),
    postalCode: value.postalCode.trim(),
  };
}

const normName = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
const digits = (v: string) => v.replace(/\D/g, "");

/** The form holds exactly this saved consignee's address (it was filled from them). */
function holdsSaved(value: RecipientForm, r: SavedRecipientDto): boolean {
  return (
    normName(value.name) === normName(r.name) &&
    value.addressLine1.trim() === (r.addressLine1 ?? "").trim() &&
    value.postalCode.trim() === (r.postalCode ?? "").trim()
  );
}

/**
 * The saved consignee a name or phone just typed belongs to, when it is safe to fill the rest in:
 * exactly one saved consignee matches (a name shared by two is left to the "Saved recipients"
 * list, where the city tells them apart), and the form is not holding something else the person
 * typed. Filling is allowed over an empty form or over another saved consignee, never over a new
 * address being typed by hand.
 */
export function matchSavedRecipient(
  saved: SavedRecipientDto[],
  value: RecipientForm,
  key: "name" | "phone",
  typed: string,
): SavedRecipientDto | null {
  const matches =
    key === "name"
      ? normName(typed)
        ? saved.filter((r) => normName(r.name) === normName(typed))
        : []
      : digits(typed).length >= 6
        ? saved.filter((r) => digits(r.phone ?? "") === digits(typed))
        : [];
  if (matches.length !== 1) return null;
  const [match] = matches;
  if (holdsSaved(value, match)) return null; // already filled from them
  const others = (Object.keys(value) as (keyof RecipientForm)[]).filter((k) => k !== key);
  const untouched = others.every((k) => !value[k].trim());
  return untouched || saved.some((r) => holdsSaved(value, r)) ? match : null;
}

export function RecipientFields({
  value,
  onChange,
  errors,
  isIndia,
  country,
  onCountryChange,
  idPrefix = "recipient",
  saved,
  onPickSaved,
}: {
  value: RecipientForm;
  onChange: Dispatch<SetStateAction<RecipientForm>>;
  errors: RecipientErrors;
  /** India verifies its PIN against India Post; every other country is checked worldwide. */
  isIndia: boolean;
  /** Destination country (name or ISO code) — scopes the worldwide postal-code lookup. */
  country: string;
  /**
   * Given where the country is not fixed yet (the partner at the door on a booking with none):
   * the postal code may then set it. Left out where the price was quoted for a country.
   */
  onCountryChange?: (countryName: string) => void;
  idPrefix?: string;
  /**
   * Consignees this customer has shipped to before. Their names and phones are suggested as they
   * are typed, and typing one in full fills the rest of their details through `onPickSaved`.
   */
  saved?: SavedRecipientDto[];
  onPickSaved?: (recipient: SavedRecipientDto) => void;
}) {
  const savedList = saved ?? [];
  const namesId = useId();
  const phonesId = useId();
  const autofill = Boolean(onPickSaved) && savedList.length > 0;
  // India keeps the India Post field, unless the country is still open: then one worldwide field
  // (which asks India Post for a PIN itself) can also say which country it is.
  const usePinField = isIndia && !onCountryChange;
  const field = (key: keyof RecipientForm) => ({
    id: `${idPrefix}-${key}`,
    value: value[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = e.target.value;
      // A saved consignee's name or phone, typed or picked from the suggestions: fill them in.
      if (autofill && (key === "name" || key === "phone")) {
        const match = matchSavedRecipient(savedList, value, key, next);
        if (match) {
          onPickSaved!(match);
          return;
        }
      }
      onChange((prev) => ({ ...prev, [key]: next }));
    },
    error: Boolean(errors[key]),
  });

  return (
    <div className="space-y-4">
      {autofill && (
        <>
          <datalist id={namesId}>
            {savedList.map((r, i) => (
              <option key={i} value={r.name} label={[r.city, r.country].filter(Boolean).join(", ")} />
            ))}
          </datalist>
          <datalist id={phonesId}>
            {savedList
              .filter((r) => r.phone)
              .map((r, i) => (
                <option key={i} value={r.phone} label={r.name} />
              ))}
          </datalist>
        </>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Recipient name" htmlFor={`${idPrefix}-name`} error={errors.name}>
          <Input {...field("name")} list={autofill ? namesId : undefined} autoComplete={autofill ? "off" : undefined} />
        </Field>
        <Field label="Recipient phone" htmlFor={`${idPrefix}-phone`} error={errors.phone}>
          <Input
            type="tel"
            {...field("phone")}
            list={autofill ? phonesId : undefined}
            autoComplete={autofill ? "off" : undefined}
          />
        </Field>
        <Field label="Alternate phone (optional)" htmlFor={`${idPrefix}-alternatePhone`} error={errors.alternatePhone}>
          <Input type="tel" {...field("alternatePhone")} />
        </Field>
      </div>
      <Field label="Address line 1" htmlFor={`${idPrefix}-addressLine1`} error={errors.addressLine1}>
        {/* Google address search: picking a suggestion fills the rest of the address. Typing
            freely still works, and it is a plain field whenever Maps is unavailable. */}
        <AddressAutocomplete
          id={`${idPrefix}-addressLine1`}
          value={value.addressLine1}
          onChange={(addressLine1) => onChange((prev) => ({ ...prev, addressLine1 }))}
          onSelect={(picked) =>
            onChange((prev) => ({
              ...prev,
              addressLine1: picked.addressLine1 || prev.addressLine1,
              city: picked.city || prev.city,
              state: picked.state || prev.state,
              postalCode: picked.postalCode || prev.postalCode,
            }))
          }
          regionCodes={isIndia ? ["in"] : undefined}
          error={Boolean(errors.addressLine1)}
          placeholder="Start typing the address"
        />
      </Field>
      <Field label="Address line 2 (optional)" htmlFor={`${idPrefix}-addressLine2`}>
        <Input {...field("addressLine2")} />
      </Field>
      {/* The code first: it fills the city and state (and, where open, the country). */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label={usePinField ? "PIN code" : country || !onCountryChange ? "Postal / ZIP code" : "Postal / ZIP code (fills the country)"}
          htmlFor={`${idPrefix}-postalCode`}
          error={errors.postalCode}
        >
          {usePinField ? (
            <PincodeInput
              id={`${idPrefix}-postalCode`}
              value={value.postalCode}
              onChange={(postalCode) => onChange((prev) => ({ ...prev, postalCode }))}
              onResolved={({ city, district, state }) =>
                // The PIN wins over a city/state typed before it; a later edit still sticks.
                onChange((prev) => ({
                  ...prev,
                  city: city || district || prev.city,
                  state: state || prev.state,
                }))
              }
              error={Boolean(errors.postalCode)}
            />
          ) : (
            <PostalCodeInput
              id={`${idPrefix}-postalCode`}
              value={value.postalCode}
              country={country}
              canChooseCountry={Boolean(onCountryChange)}
              onChange={(postalCode) => onChange((prev) => ({ ...prev, postalCode }))}
              onResolved={(place) => {
                // Same rule as the PIN: the code wins over a city/state typed before it.
                onChange((prev) => ({
                  ...prev,
                  city: place.city || place.district || prev.city,
                  state: place.state || prev.state,
                }));
                if (onCountryChange && place.countryName !== country) onCountryChange(place.countryName);
              }}
              error={Boolean(errors.postalCode)}
            />
          )}
        </Field>
        <Field label="City" htmlFor={`${idPrefix}-city`} error={errors.city}>
          <Input {...field("city")} />
        </Field>
        <Field label="State / region" htmlFor={`${idPrefix}-state`} error={errors.state}>
          <Input {...field("state")} />
        </Field>
      </div>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
