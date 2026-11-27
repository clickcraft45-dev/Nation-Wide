"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Barcode, Check, Copy, Printer } from "lucide-react";
import type { AwbBookingDto, AwbProviderDto, PickupRequestDto } from "@nationwide/shared-types";
import { apiClient } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/select";
import { AwbBookingsList } from "@/components/orders/awb-bookings-list";
import { VENDOR_SUGGESTIONS } from "@/components/orders/awb-lookups";
import { vendorFromRate } from "@/components/orders/awb-sheet";

/**
 * On the order page: pick the provider (the reseller we book through) and the sub-provider (the
 * carrier behind it: UPS, DHL, FedEx…), then open the AWB entry for this order with both set.
 * Once booked, the AWB shows here with a copy button.
 */
export function AwbBookingCard({
  orderId,
  pickup,
  mappedAwb,
}: {
  orderId: string;
  pickup: PickupRequestDto | null;
  /** The AWB already on the order's shipment, if any. */
  mappedAwb: string | null;
}) {
  const router = useRouter();
  const [providers, setProviders] = useState<AwbProviderDto[]>([]);
  const [bookings, setBookings] = useState<AwbBookingDto[]>([]);
  const [provider, setProvider] = useState("");
  // The carrier the customer was quoted ("UPS - Saver" -> UPS) is the usual choice.
  const [vendor, setVendor] = useState(() => vendorFromRate(pickup?.rateProviderName).vendorName);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiClient.get<AwbProviderDto[]>("/admin/awb/providers").catch(() => []),
      apiClient.get<AwbBookingDto[]>(`/admin/awb/bookings?orderId=${orderId}`).catch(() => []),
    ]).then(([p, b]) => {
      if (cancelled) return;
      setProviders(p);
      setBookings(b);
      // Start on a provider that can book, else the first.
      setProvider((cur) => cur || (p.find((x) => x.configured) ?? p[0])?.code || "");
    });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  const booked = bookings.find((b) => b.status === "SUCCESS");
  const awb = mappedAwb ?? booked?.awbNo ?? null;
  const vendors = vendor && !VENDOR_SUGGESTIONS.includes(vendor) ? [vendor, ...VENDOR_SUGGESTIONS] : VENDOR_SUGGESTIONS;

  async function copy() {
    if (!awb) return;
    try {
      await navigator.clipboard.writeText(awb);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the number is on screen to copy by hand.
    }
  }

  function open() {
    const q = new URLSearchParams({ provider, order: orderId });
    if (vendor) q.set("vendor", vendor);
    router.push(`/admin/awb?${q.toString()}`);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Barcode className="h-4 w-4" aria-hidden />
          AWB
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {awb && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{booked ? `Booked with ${booked.providerName}` : "AWB on this order"}</p>
              <p className="truncate font-mono text-base font-semibold text-foreground">{awb}</p>
            </div>
            <button
              type="button"
              onClick={copy}
              aria-label={`Copy AWB ${awb}`}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {copied ? <Check className="h-4 w-4 text-success" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            </button>
            <span className="sr-only" aria-live="polite">
              {copied ? "Copied" : ""}
            </span>
          </div>
        )}
        {booked?.awbNo && (
          <Link
            href={`/admin/awb-label/${booked.id}`}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-foreground px-4 text-sm font-medium text-foreground hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Printer className="h-4 w-4" aria-hidden />
            Print AWB label
          </Link>
        )}

        {providers.length === 0 ? (
          <p className="text-sm text-muted-foreground">Loading providers…</p>
        ) : (
          <>
            <div className="space-y-1.5">
              <label htmlFor="awb-card-provider" className="text-sm font-medium text-foreground">
                Provider
              </label>
              <NativeSelect id="awb-card-provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
                {providers.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.configured ? p.name : `${p.name} (not set up)`}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="awb-card-vendor" className="text-sm font-medium text-foreground">
                Sub provider
              </label>
              <NativeSelect id="awb-card-vendor" value={vendor} onChange={(e) => setVendor(e.target.value)}>
                <option value="">Choose on the next page</option>
                {vendors.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
              {pickup?.rateProviderName && (
                <p className="text-xs text-muted-foreground">Quoted to the customer: {pickup.rateProviderName}</p>
              )}
            </div>
            <Button type="button" className="w-full" onClick={open} disabled={!provider}>
              {awb ? "Book another AWB" : "Open AWB entry"} <ArrowRight className="h-4 w-4" aria-hidden />
            </Button>
          </>
        )}

        {bookings.length > 0 && <AwbBookingsList bookings={bookings} />}
      </CardContent>
    </Card>
  );
}
