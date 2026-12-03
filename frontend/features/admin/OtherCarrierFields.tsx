"use client";

import {
  OTHER_PROVIDER_CODE,
  isHttpUrl,
  type ShippingProviderDto,
} from "@nationwide/shared-types";
import { FieldError, Input, Label } from "@/components/ui/input";

/** Providers in the order staff pick from: the integrated ones A to Z, then "Others" last. */
export function orderProviders(providers: ShippingProviderDto[]): ShippingProviderDto[] {
  return [...providers].sort(
    (a, b) =>
      Number(a.code === OTHER_PROVIDER_CODE) - Number(b.code === OTHER_PROVIDER_CODE) ||
      a.name.localeCompare(b.name),
  );
}

export function isOtherProvider(providers: ShippingProviderDto[], providerId: string): boolean {
  return providers.find((p) => p.id === providerId)?.code === OTHER_PROVIDER_CODE;
}

/** Why the Others tracking link cannot be saved, or null when it can. */
export function otherLinkProblem(url: string): string | null {
  if (!url.trim()) return "Paste the carrier's tracking link.";
  if (!isHttpUrl(url)) return "Enter the full link, starting with https://";
  return null;
}

/**
 * For an AWB with a carrier we have no feed for: who it is (optional) and the page that tracks
 * it (required). A customer tracking this parcel on our site is sent to that page.
 */
export function OtherCarrierFields({
  idPrefix,
  name,
  url,
  onNameChange,
  onUrlChange,
  error,
  disabled,
}: {
  idPrefix: string;
  name: string;
  url: string;
  onNameChange: (value: string) => void;
  onUrlChange: (value: string) => void;
  error: string | null;
  disabled?: boolean;
}) {
  return (
    <div className="grid gap-2 rounded-xl border border-dashed border-border p-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-other-name`}>
          Carrier name <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id={`${idPrefix}-other-name`}
          value={name}
          disabled={disabled}
          maxLength={80}
          autoComplete="off"
          placeholder="e.g. Aramex"
          onChange={(e) => onNameChange(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-other-url`}>Tracking link</Label>
        <Input
          id={`${idPrefix}-other-url`}
          type="url"
          inputMode="url"
          required
          value={url}
          disabled={disabled}
          maxLength={2000}
          autoComplete="off"
          spellCheck={false}
          placeholder="https://"
          error={Boolean(error)}
          aria-describedby={`${idPrefix}-other-help`}
          onChange={(e) => onUrlChange(e.target.value)}
        />
      </div>
      <p id={`${idPrefix}-other-help`} className="text-xs text-muted-foreground sm:col-span-2">
        Customers who track this parcel on our site go straight to this link.
      </p>
      {error && (
        <div className="sm:col-span-2">
          <FieldError>{error}</FieldError>
        </div>
      )}
    </div>
  );
}
