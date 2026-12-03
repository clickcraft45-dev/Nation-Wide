"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { MapPin, Navigation, User } from "lucide-react";
import type {
  OrderDto,
  CustomerDto,
  PickupRequestDto,
  ShippingProviderDto,
} from "@nationwide/shared-types";
import { apiClient, ApiError } from "@/lib/api-client";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { BackLink } from "@/components/ui/back-link";
import { ErrorState } from "@/components/ui/page-state";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderStatusBadge } from "@/components/ui/status-badge";
import { ShipmentAwbCard } from "@/components/orders/shipment-awb-card";
import { OrderTrackingPanel } from "@/components/orders/order-tracking-panel";
import { ParcelContentsCard } from "@/components/shipment/parcel-contents-card";
import { OrderPickupCard } from "@/components/orders/order-pickup-card";
import { OrderPaymentCard } from "@/components/orders/order-payment-card";
import { OrderDocumentsCard } from "@/components/orders/order-documents-card";
import { AwbHistoryCard } from "@/components/orders/awb-history-card";
import { AwbBookingCard } from "@/components/orders/awb-booking-card";
import { OrderCustomsInvoice } from "@/components/orders/order-customs-invoice";

export default function AdminOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const [order, setOrder] = useState<OrderDto | null>(null);
  const [customer, setCustomer] = useState<CustomerDto | null>(null);
  const [providers, setProviders] = useState<ShippingProviderDto[]>([]);
  // The pickup this order was created from — its boxes and contents are what the carrier asks for.
  const [pickup, setPickup] = useState<PickupRequestDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Bumped after an AWB is mapped so the effect below refetches and the card redraws with the
  // new number, rather than the page holding a stale copy until a manual reload.
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // Refetching when the route param changes is a one-shot lookup, not a subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsLoading(true);
    setError(null);

    apiClient
      .get<OrderDto>(`/orders/${params.id}`)
      .then(async (orderRes) => {
        if (cancelled) return;
        setOrder(orderRes);
        const [customerRes, providersRes, pickupsRes] = await Promise.all([
          apiClient.get<CustomerDto>(`/customers/${orderRes.customerId}`),
          apiClient.get<ShippingProviderDto[]>("/shipping-providers"),
          // Older orders (and ones created outside the pickup flow) have none — not an error.
          apiClient.get<PickupRequestDto[]>(`/admin/pickup-requests?orderId=${orderRes.id}`).catch(() => []),
        ]);
        if (cancelled) return;
        setCustomer(customerRes);
        setProviders(providersRes);
        setPickup(pickupsRes[0] ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError && err.status === 404
            ? "Order not found."
            : "Failed to load this order.",
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [params.id, reloadKey]);

  return (
    <div className="max-w-6xl space-y-6">
      <BackLink href="/admin/orders">Back to orders</BackLink>

      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}

      {!isLoading && error && <ErrorState message={error} />}

      {!isLoading && !error && order && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold text-foreground">
                Order {order.id.slice(0, 8)}
              </h1>
              <p className="text-sm text-muted-foreground">
                Created {new Date(order.createdAt).toLocaleString()}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <OrderStatusBadge status={order.status} />
              <OrderCustomsInvoice order={order} customer={customer} pickup={pickup} />
            </div>
          </div>


          {/* Two columns from lg up: the order's own record on the left, where it lives now, and
              the parcel's journey on the right. Below lg they stack and the tracking rail lands
              under the shipments it describes. */}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <User className="h-4 w-4" aria-hidden />
                    Customer
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {customer ? (
                    <div className="space-y-1 text-sm">
                      <Link
                        href={`/admin/customers/${customer.id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {customer.name}
                      </Link>
                      <p className="text-muted-foreground">{customer.phone}</p>
                      {customer.alternatePhone && (
                        <p className="text-muted-foreground">{customer.alternatePhone} (alternate)</p>
                      )}
                      {customer.email && (
                        <p className="text-muted-foreground">
                          {customer.email}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Customer not found.
                    </p>
                  )}
                </CardContent>
              </Card>

              <ConsigneeCard order={order} pickup={pickup} />

              {pickup && <OrderPickupCard pickup={pickup} />}

              {pickup && (
                <ParcelContentsCard
                  pickup={pickup}
                  showPickupLink
                  onPickupChange={setPickup}
                />
              )}

              <OrderPaymentCard order={order} onChanged={() => setReloadKey((k) => k + 1)} />

              <OrderDocumentsCard orderId={order.id} customerId={order.customerId} />

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <MapPin className="h-4 w-4" aria-hidden />
                    Shipments
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                  {order.shipments.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      No shipments on this order.
                    </p>
                  )}
                  {order.shipments.map((shipment) => (
                    <ShipmentAwbCard
                      key={shipment.id}
                      shipment={shipment}
                      providers={providers}
                      customerName={customer?.name ?? order.customerName}
                      destination={order.destination}
                      onMapped={() => setReloadKey((k) => k + 1)}
                    />
                  ))}
                </CardContent>
              </Card>
            </div>

            {/* The journey, then the AWB action under it. Not sticky: with the AWB card the column
                can be taller than the screen, and a stuck column hides its own bottom. */}
            <aside className="space-y-6 lg:self-start">
              <OrderTrackingPanel shipments={order.shipments} />
              {/* Provider and sub-provider, then the AWB entry for this order. */}
              <AwbBookingCard
                key={pickup?.id ?? "no-pickup"}
                orderId={order.id}
                pickup={pickup}
                mappedAwb={order.shipments.find((sh) => sh.externalTrackingNumber)?.externalTrackingNumber ?? null}
              />
              <AwbHistoryCard shipments={order.shipments} />
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Who the parcel is going to. Read from the pickup when there is one, because the partner may
 * have taken down or corrected the address at the door; otherwise from the order's quote.
 */
function ConsigneeCard({ order, pickup }: { order: OrderDto; pickup: PickupRequestDto | null }) {
  const fromPickup = pickup?.recipient;
  const c = order.consignee;
  const name = fromPickup?.name ?? c?.name ?? null;
  const phone = fromPickup?.phone ?? c?.phone ?? null;
  const altPhone = (fromPickup ? fromPickup.alternatePhone : c?.alternatePhone) ?? null;
  const lines = fromPickup
    ? [
        fromPickup.addressLine1,
        fromPickup.addressLine2,
        [fromPickup.city, fromPickup.state, fromPickup.postalCode].filter(Boolean).join(", "),
        pickup?.destCountry ?? c?.country,
      ]
    : [
        c?.addressLine1,
        c?.addressLine2,
        [c?.city, c?.state, c?.postalCode].filter(Boolean).join(", "),
        c?.country,
      ];
  const address = lines.filter((line): line is string => Boolean(line && line.trim()));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Navigation className="h-4 w-4" aria-hidden />
          Consignee
        </CardTitle>
      </CardHeader>
      <CardContent>
        {name || address.length > 0 ? (
          <div className="space-y-1 text-sm">
            <p className="font-medium text-foreground">{name ?? "Name not taken down yet"}</p>
            {phone && (
              <a href={`tel:${phone}`} className="block text-muted-foreground hover:text-foreground hover:underline">
                {phone}
              </a>
            )}
            {altPhone && (
              <a href={`tel:${altPhone}`} className="block text-muted-foreground hover:text-foreground hover:underline">
                {altPhone} <span className="text-xs">(alternate)</span>
              </a>
            )}
            {address.map((line, i) => (
              <p key={i} className="text-muted-foreground">
                {line}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No consignee recorded on this order.</p>
        )}
      </CardContent>
    </Card>
  );
}
