"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, FilePlus2, PackageCheck } from "lucide-react";
import type { AwbBookingDto, AwbProviderDto, CustomerDto, OrderDto, PickupRequestDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState, ErrorState } from "@/components/ui/page-state";
import { SearchInput } from "@/components/ui/search-input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { AwbBookingPanel } from "@/components/orders/awb-booking-panel";
import { AwbBookingsList } from "@/components/orders/awb-bookings-list";
import { cn } from "@/lib/utils/cn";

const BLANK = "new";

interface Loaded {
  order: OrderDto;
  customer: CustomerDto | null;
  pickup: PickupRequestDto | null;
}

/**
 * Booking AWBs, one provider tab at a time (World First, Atlantic, United Express). The left list
 * is every order still without an AWB; picking one opens its booking sheet, filled in from the
 * order. "New AWB" starts a blank sheet for a shipment that is not an order here. Provider and
 * order live in the URL, so a sheet can be linked to and survives a reload.
 */
export default function AdminAwbPage() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [providers, setProviders] = useState<AwbProviderDto[]>([]);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [bookings, setBookings] = useState<AwbBookingDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  const provider = providers.find((p) => p.code === params.get("provider")) ?? providers[0];
  const selected = params.get("order");
  // The sub-provider chosen on the order page, carried into the sheet.
  const vendor = params.get("vendor") ?? undefined;

  function go(next: { provider?: string; order?: string | null }) {
    const q = new URLSearchParams(params.toString());
    if (next.provider !== undefined) q.set("provider", next.provider);
    if (next.order === null) q.delete("order");
    else if (next.order !== undefined) q.set("order", next.order);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  }

  function load() {
    setIsLoading(true);
    setError(null);
    Promise.all([
      apiClient.get<AwbProviderDto[]>("/admin/awb/providers"),
      // Orders still waiting for an AWB, newest first; cancelled ones are left out server-side.
      apiClient.get<OrderDto[]>("/orders?awb=unmapped&page=1&pageSize=100&sortKey=createdAt&sortDir=desc"),
      apiClient.get<AwbBookingDto[]>("/admin/awb/bookings"),
    ])
      .then(([p, o, b]) => {
        setProviders(p);
        setOrders(o);
        setBookings(b);
      })
      .catch((err) => setError(errorMessage(err, "Couldn't load the providers and orders.")))
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    // One-shot lookup, not a subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  // Orders booked here but not yet mapped for tracking are not waiting any more.
  const booked = useMemo(
    () => new Set(bookings.filter((b) => b.status === "SUCCESS" && b.orderId).map((b) => b.orderId!)),
    [bookings],
  );

  const waiting = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter(
      (o) =>
        !booked.has(o.id) &&
        (!q ||
          o.id.toLowerCase().includes(q) ||
          (o.customerName ?? "").toLowerCase().includes(q) ||
          (o.destination ?? "").toLowerCase().includes(q) ||
          o.shipments.some((s) => s.internalTrackingNumber.toLowerCase().includes(q))),
    );
  }, [orders, booked, search]);

  const providerBookings = bookings.filter((b) => b.providerCode === provider?.code).slice(0, 20);

  // The order's customer and pickup, for the sheet to fill itself from.
  useEffect(() => {
    if (!selected || selected === BLANK) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoaded(null);
      return;
    }
    let cancelled = false;
    setOpenError(null);
    setLoaded(null);
    apiClient
      .get<OrderDto>(`/orders/${selected}`)
      .then(async (order) => {
        const [customer, pickups] = await Promise.all([
          apiClient.get<CustomerDto>(`/customers/${order.customerId}`).catch(() => null),
          apiClient.get<PickupRequestDto[]>(`/admin/pickup-requests?orderId=${order.id}`).catch(() => []),
        ]);
        if (!cancelled) setLoaded({ order, customer, pickup: pickups[0] ?? null });
      })
      .catch((err) => {
        if (!cancelled) setOpenError(errorMessage(err, "Couldn't open this order."));
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">AWB</h1>
          <p className="text-sm text-muted-foreground">Book AWB numbers with each provider.</p>
        </div>
        {provider && (
          <Button type="button" variant="secondary" onClick={() => go({ order: BLANK })}>
            <FilePlus2 className="h-4 w-4" aria-hidden /> New AWB with {provider.name}
          </Button>
        )}
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {isLoading && <Skeleton className="h-11 w-96" />}

      {!isLoading && !error && provider && (
        <>
          <div className="max-w-full overflow-x-auto">
            <SegmentedControl
              ariaLabel="Provider"
              options={providers.map((p) => ({ value: p.code, label: p.configured ? p.name : `${p.name} (not set up)` }))}
              value={provider.code}
              onChange={(code) => go({ provider: code })}
            />
          </div>

          {/* With a sheet open it takes the full width, as Xpresion's AWB entry does; the list is
              one click back. */}
          {selected && (
            <button
              type="button"
              onClick={() => go({ order: null })}
              className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> Orders waiting for an AWB
            </button>
          )}
          <div className={cn("grid gap-5", !selected && "xl:grid-cols-[20rem_minmax(0,1fr)]")}>
            <Card className={cn("self-start", selected && "hidden")}>
              <CardContent className="space-y-3 pt-5">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Waiting for an AWB</h2>
                  <p className="text-xs text-muted-foreground">
                    {waiting.length} {waiting.length === 1 ? "order" : "orders"}
                  </p>
                </div>
                <SearchInput
                  placeholder="Order, customer or tracking…"
                  aria-label="Search orders waiting for an AWB"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {waiting.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    {search ? "No order matches that search." : "Every order has its AWB."}
                  </p>
                ) : (
                  <ul className="max-h-[32rem] space-y-1 overflow-y-auto overscroll-contain">
                    {waiting.map((o) => {
                      const active = selected === o.id;
                      return (
                        <li key={o.id}>
                          <button
                            type="button"
                            aria-current={active || undefined}
                            onClick={() => go({ order: o.id })}
                            className={cn(
                              "w-full rounded-lg px-3 py-2.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              active ? "bg-foreground text-background" : "hover:bg-muted",
                            )}
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate font-medium">{o.customerName ?? "Customer"}</span>
                              <span className={cn("shrink-0 font-mono text-xs", active ? "text-background/70" : "text-muted-foreground")}>
                                {o.shipments[0]?.internalTrackingNumber ?? o.id.slice(0, 8)}
                              </span>
                            </span>
                            <span className={cn("mt-0.5 block truncate text-xs", active ? "text-background/70" : "text-muted-foreground")}>
                              {o.destination ?? "No destination yet"} ·{" "}
                              <time dateTime={o.createdAt}>
                                {new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(new Date(o.createdAt))}
                              </time>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <div className="min-w-0 space-y-5">
              {!selected && (
                <EmptyState
                  icon={<PackageCheck className="h-8 w-8" aria-hidden />}
                  title={`Pick an order to book with ${provider.name}`}
                  description="Its booking sheet opens here, filled in from the order. Or start a new AWB for a shipment that is not an order."
                />
              )}
              {selected === BLANK && (
                <AwbBookingPanel
                  key={`blank-${provider.code}`}
                  title={`New AWB with ${provider.name}`}
                  order={null}
                  customer={null}
                  pickup={null}
                  providers={providers}
                  providerCode={provider.code}
                  vendorName={vendor}
                  onCancel={() => go({ order: null })}
                />
              )}
              {selected && selected !== BLANK && openError && <ErrorState message={openError} />}
              {selected && selected !== BLANK && !openError && !loaded && <Skeleton className="h-96 w-full" />}
              {loaded && (
                <AwbBookingPanel
                  key={`${loaded.order.id}-${provider.code}-${vendor ?? ""}`}
                  title={`Order ${loaded.order.shipments[0]?.internalTrackingNumber ?? loaded.order.id.slice(0, 8)}`}
                  order={loaded.order}
                  customer={loaded.customer}
                  pickup={loaded.pickup}
                  providers={providers}
                  providerCode={provider.code}
                  vendorName={vendor}
                  onCancel={() => go({ order: null })}
                  onBooked={() => router.push(`/admin/orders/${loaded.order.id}`)}
                />
              )}
              {!selected && providerBookings.length > 0 && <AwbBookingsList bookings={providerBookings} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
