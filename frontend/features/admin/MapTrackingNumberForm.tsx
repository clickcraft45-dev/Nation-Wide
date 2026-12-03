"use client";

import { useState } from "react";
import type { ShippingProviderDto } from "@nationwide/shared-types";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  OtherCarrierFields,
  isOtherProvider,
  orderProviders,
  otherLinkProblem,
} from "./OtherCarrierFields";

/** The carrier staff typed in for an "Others" AWB. */
export interface OtherCarrierInput {
  otherCarrierName?: string;
  otherCarrierTrackingUrl?: string;
}

export function MapTrackingNumberForm({
  providers,
  currentProviderId,
  onSubmit,
  isSubmitting,
}: {
  providers: ShippingProviderDto[];
  currentProviderId: string;
  onSubmit: (
    providerId: string,
    externalTrackingNumber: string,
    other?: OtherCarrierInput,
  ) => Promise<void>;
  isSubmitting: boolean;
}) {
  const [providerId, setProviderId] = useState(currentProviderId);
  const [value, setValue] = useState("");
  const [otherName, setOtherName] = useState("");
  const [otherUrl, setOtherUrl] = useState("");
  const [otherError, setOtherError] = useState<string | null>(null);
  const isOther = isOtherProvider(providers, providerId);

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return;
        if (isOther) {
          const problem = otherLinkProblem(otherUrl);
          setOtherError(problem);
          if (problem) {
            document.getElementById("map-awb-other-url")?.focus();
            return;
          }
          void onSubmit(providerId, value.trim(), {
            otherCarrierName: otherName.trim() || undefined,
            otherCarrierTrackingUrl: otherUrl.trim(),
          });
          return;
        }
        void onSubmit(providerId, value.trim());
      }}
    >
      <NativeSelect
        value={providerId}
        onChange={(e) => setProviderId(e.target.value)}
        aria-label="Reseller / provider"
      >
        {orderProviders(providers).map((provider) => (
          <option key={provider.id} value={provider.id}>
            {provider.name}
          </option>
        ))}
      </NativeSelect>
      {isOther && (
        <OtherCarrierFields
          idPrefix="map-awb"
          name={otherName}
          url={otherUrl}
          onNameChange={setOtherName}
          onUrlChange={(v) => {
            setOtherUrl(v);
            if (otherError) setOtherError(null);
          }}
          error={otherError}
          disabled={isSubmitting}
        />
      )}
      <div className="flex gap-2">
        <div className="flex-1">
          <Input
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="AWB / carrier tracking number"
            aria-label="AWB / carrier tracking number"
          />
        </div>
        <Button type="submit" variant="secondary" isLoading={isSubmitting}>
          {isSubmitting ? "Saving…" : "Map"}
        </Button>
      </div>
    </form>
  );
}
