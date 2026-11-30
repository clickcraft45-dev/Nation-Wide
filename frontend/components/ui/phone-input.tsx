"use client";

import { useMemo, useState } from "react";
import { NativeSelect } from "@/components/ui/select";
import { cn } from "@/lib/utils/cn";
import { Input } from "@/components/ui/input";
import {
  DIAL_COUNTRIES as countries,
  fromE164,
  normalizeNational,
  toE164,
} from "@/lib/dial-codes";

/**
 * A phone field with its country in front of it.
 *
 * The value handed to `onChange` is always E.164 ("+919876543210") — the format the API's
 * validator requires — so callers keep storing exactly the string they stored before and no
 * server-side change is needed. Splitting the country out is purely how it is entered: asking
 * someone to type "+91" themselves is the single most common way this field got rejected.
 */
export function PhoneInput({
  id,
  value,
  onChange,
  error,
  disabled,
  autoComplete = "tel",
  className,
}: {
  id?: string;
  /** E.164, or "" when empty. */
  value: string;
  onChange: (e164: string) => void;
  error?: boolean;
  disabled?: boolean;
  autoComplete?: string;
  className?: string;
}) {
  // Only the country the user picked while the number was still empty. Once there are digits,
  // the country is read back out of `value` itself — see below.
  const [pickedCountry, setPickedCountry] = useState<string | null>(null);

  // Both displayed fields are derived from `value` on every render rather than mirrored into
  // state. Mirroring needs an effect to re-sync whenever a parent supplies a different number
  // (an edit dialog loading a record, a form reset), and that effect renders once with the stale
  // number before correcting itself. Deriving has no stale frame and no effect to keep honest.
  const parsed = useMemo(() => fromE164(value, countries), [value]);
  // The explicit pick wins while it still agrees with the number, so choosing "+1 US" does not
  // flip to CA on the first keystroke — several countries share a dial code and parsing alone
  // cannot tell them apart.
  const pickedDial = countries.find((c) => c.code === pickedCountry)?.dial;
  const pickedStillFits =
    pickedCountry !== null &&
    (!value || (pickedDial ? value.startsWith(pickedDial) : false));
  const countryCode = pickedStillFits ? pickedCountry : parsed.countryCode;
  const nationalNumber = parsed.nationalNumber;
  const dial = countries.find((c) => c.code === countryCode)?.dial ?? "+91";

  function selectCountry(nextCode: string) {
    setPickedCountry(nextCode);
    const nextDial = countries.find((c) => c.code === nextCode)?.dial ?? dial;
    // Re-fitted to the new country: ten digits kept for India may be too many for Singapore.
    onChange(
      toE164(nextDial, normalizeNational(nextCode, nextDial, nationalNumber)),
    );
  }

  return (
    <div className={cn("flex gap-2", className)}>
      <NativeSelect
        value={countryCode}
        onChange={(e) => selectCountry(e.target.value)}
        disabled={disabled}
        aria-label="Country calling code"
        aria-invalid={error || undefined}
        className="w-28"
      >
        {countries.map((country) => (
          // The dial code leads, because that is what someone is scanning the list for; the name
          // follows so two countries sharing +1 are still distinguishable.
          <option key={country.code} value={country.code}>
            {country.dial} {country.code}
          </option>
        ))}
      </NativeSelect>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete={autoComplete}
        className="flex-1"
        placeholder="9876543210"
        value={nationalNumber}
        disabled={disabled}
        error={error}
        onChange={(e) =>
          onChange(
            toE164(dial, normalizeNational(countryCode, dial, e.target.value)),
          )
        }
      />
    </div>
  );
}
