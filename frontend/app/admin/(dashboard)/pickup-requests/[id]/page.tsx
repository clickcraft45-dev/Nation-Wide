"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { DetailLayout } from "@/components/ui/detail-layout";
import { BackLink } from "@/components/ui/back-link";
import type { PickupRequestDto, PaymentMethodCode } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { useToast } from "@/components/ui/toast";
import { PartnerPicker } from "@/components/shipment/partner-picker";
import { ParcelContentsCard } from "@/components/shipment/parcel-contents-card";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/page-state";
import { PickupRequestStatusBadge } from "@/components/ui/status-badge";
import { EditAddressDialog } from "@/components/pickup-requests/edit-address-dialog";
import { PickupChecklist, hasChecklist } from "@/components/pickup-requests/pickup-checklist";

const PAYMENT_METHOD_LABEL: Record<PaymentMethodCode, string> = {
  CASH: "Cash",
  UPI: "UPI",
  BANK_TRANSFER: "Bank Transfer",
  RAZORPAY: "Card",
};

function formatMoney(amount: number, currency: string): string {
  return `${currency} ${Math.round(amount).toLocaleString("en-IN")}`;
}

export default function AdminPickupRequestDetailPage() {
  const params = useParams<{ id: string }>();

  const [pickup, setPickup] = useState<PickupRequestDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();
  const [reassignTo, setReassignTo] = useState<string | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);

  async function assign() {
    if (!reassignTo || !pickup) return;
    setIsAssigning(true);
    try {
      const updated = await apiClient.patch<PickupRequestDto>(`/admin/pickup-requests/${pickup.id}/assign`, {
        partnerId: reassignTo,
      });
      setPickup(updated);
      setReassignTo(null);
      showToast({ variant: "success", title: `Assigned to ${updated.assignedPartnerName}` });
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't assign the partner.") });
    } finally {
      setIsAssigning(false);
    }
  }

  function load() {
    setIsLoading(true);
    setError(null);
    apiClient
      .get<PickupRequestDto>(`/admin/pickup-requests/${params.id}`)
      .then(setPickup)
      .catch((err) => {
        setError(errorMessage(err, "Couldn't load this pickup request."));
      })
      .finally(() => setIsLoading(false));
  }

  useEffect(() => {
    // One-shot lookup keyed off the route param, not a subscription.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (error || !pickup) {
    return <ErrorState message={error ?? "Pickup request not found."} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <BackLink href="/admin/pickup-requests">Back to pickup requests</BackLink>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{pickup.customerName}</h1>
          <p className="text-sm text-muted-foreground">{pickup.customerPhone}</p>
        </div>
        <PickupRequestStatusBadge status={pickup.status} />
      </div>

      <DetailLayout
        aside={
          <>
            {pickup.status === "COMPLETED" && pickup.orderId && (
              <Card>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-5">
                  <p className="text-sm font-medium text-success">
                    Order generated and ready for carrier assignment / AWB mapping.
                  </p>
                  <Link href={`/admin/orders/${pickup.orderId}`}>
                    <Button variant="secondary" size="sm">
                      View Order
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            )}
            {pickup.status === "REJECTED" && (
              <Card>
                <CardContent className="pt-5">
                  <p className="text-sm font-medium text-danger">Rejected: {pickup.rejectionReason}</p>
                </CardContent>
              </Card>
            )}
            <Card>
              <CardHeader>
                <CardTitle>Assignment</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Currently assigned to{" "}
                  <span className="font-medium text-foreground">
                    {pickup.assignedPartnerName ?? "no one yet"}
                  </span>
                  .
                </p>
                {pickup.arrivedAt && (
                  <p className="text-sm text-muted-foreground">
                    Partner arrived at pickup{" "}
                    <span className="font-medium text-foreground">
                      {new Date(pickup.arrivedAt).toLocaleString()}
                    </span>
                    .
                  </p>
                )}
                {/* Hand-assign or reassign until the partner is at the door. Warehouse drop-offs are
                    worked by staff, never a partner. */}
                {!pickup.dropAtWarehouse && !pickup.arrivedAt && ["PENDING_ASSIGNMENT", "ASSIGNED", "SCHEDULED"].includes(pickup.status) && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <p className="text-sm font-medium text-foreground">
                      {pickup.assignedPartnerId ? "Reassign" : "Assign"} partner
                    </p>
                    <PartnerPicker
                      value={reassignTo}
                      onChange={setReassignTo}
                      pickup={
                        pickup.pickupLatitude != null && pickup.pickupLongitude != null
                          ? { lat: pickup.pickupLatitude, lng: pickup.pickupLongitude }
                          : null
                      }
                    />
                    <Button
                      size="sm"
                      onClick={assign}
                      isLoading={isAssigning}
                      disabled={!reassignTo || reassignTo === pickup.assignedPartnerId}
                    >
                      Assign
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        }
      >
        <ParcelContentsCard pickup={pickup} onPickupChange={setPickup} />

        <Card>
          <CardHeader>
            <CardTitle>Pickup Details</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-muted-foreground">Pickup Address</p>
                  <p className="font-medium text-foreground">
                    {pickup.dropAtWarehouse
                      ? "Warehouse drop-off"
                      : `${pickup.pickupAddressLine1}${pickup.pickupAddressLine2 ? `, ${pickup.pickupAddressLine2}` : ""}, ${pickup.pickupCity}, ${pickup.pickupState} ${pickup.pickupPostalCode}`}
                  </p>
                </div>
                {!pickup.dropAtWarehouse &&
                  !pickup.orderId &&
                  !["COMPLETED", "CANCELLED", "REJECTED"].includes(pickup.status) && (
                    <EditAddressDialog
                      pickup={pickup}
                      endpoint={`/admin/pickup-requests/${pickup.id}/address`}
                      onDone={(updated) => {
                        setPickup(updated);
                        showToast({
                          variant: "success",
                          title: updated.assignedPartnerName
                            ? `Address saved. ${updated.assignedPartnerName} has been told.`
                            : "Address saved",
                        });
                      }}
                      trigger={
                        <Button size="sm" variant="secondary">
                          Edit address
                        </Button>
                      }
                    />
                  )}
              </div>
            </div>
            {pickup.pickupMapsUrl && (
              <div className="sm:col-span-2">
                <p className="text-muted-foreground">Google Maps link</p>
                <a
                  href={pickup.pickupMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all font-medium text-primary hover:underline"
                >
                  {pickup.pickupMapsUrl}
                </a>
              </div>
            )}
            {!pickup.dropAtWarehouse && (
              <div>
                <p className="text-muted-foreground">Scheduled</p>
                <p className="font-medium text-foreground">
                  {pickup.pickupDate ?? "—"} · {pickup.pickupTimeSlot ?? "—"}
                </p>
              </div>
            )}
            <div>
              <p className="text-muted-foreground">Destination</p>
              <p className="font-medium text-foreground">
                {[pickup.destCity, pickup.destState, pickup.destCountry].filter(Boolean).join(", ")}
              </p>
              {!pickup.recipient && (
                <p className="text-xs text-muted-foreground">
                  Recipient address to be taken down by the partner at pickup.
                </p>
              )}
            </div>
            <div>
              <p className="text-muted-foreground">Carrier</p>
              <p className="font-medium text-foreground">{pickup.rateProviderName ?? "Manually quoted"}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Estimated Quote</p>
              <p className="font-medium text-foreground">
                {formatMoney(pickup.estimatedPrice, pickup.currency)}
              </p>
            </div>
          </CardContent>
        </Card>

        {/* What the partner marked on completing the pickup: fragile, insurance, their checks. */}
        {hasChecklist(pickup) && (
          <Card>
            <CardHeader>
              <CardTitle>Handling and checklist</CardTitle>
            </CardHeader>
            <CardContent>
              <PickupChecklist pickup={pickup} />
            </CardContent>
          </Card>
        )}

        {pickup.verifiedAt && (
          <Card>
            <CardHeader>
              <CardTitle>Verification History</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Verified Weight</p>
                <p className="font-medium text-foreground">{pickup.verifiedWeightKg}kg</p>
              </div>
              <div>
                <p className="text-muted-foreground">Verified Quote</p>
                <p className="font-medium text-foreground">
                  {pickup.verifiedPrice !== null ? formatMoney(pickup.verifiedPrice, pickup.currency) : "—"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Verified At</p>
                <p className="font-medium text-foreground">
                  {new Date(pickup.verifiedAt).toLocaleString()}
                </p>
              </div>
              {pickup.verificationNotes && (
                <div className="sm:col-span-2">
                  <p className="text-muted-foreground">Notes</p>
                  <p className="font-medium text-foreground">{pickup.verificationNotes}</p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {pickup.paymentCollectedAt && (
          <Card>
            <CardHeader>
              <CardTitle>Collected Payment</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Method</p>
                <p className="font-medium text-foreground">
                  {pickup.paymentSplits?.length
                    ? pickup.paymentSplits
                        .map((p) => `${PAYMENT_METHOD_LABEL[p.method]} ${formatMoney(p.amount, pickup.currency)}`)
                        .join(" + ")
                    : pickup.paymentMethod
                      ? PAYMENT_METHOD_LABEL[pickup.paymentMethod]
                      : "—"}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Amount</p>
                <p className="font-medium text-foreground">
                  {pickup.collectedAmount !== null
                    ? formatMoney(pickup.collectedAmount, pickup.currency)
                    : "—"}
                </p>
              </div>
              {pickup.doorDiscount && (
                <div className="sm:col-span-2">
                  <p className="text-muted-foreground">Discount at pickup</p>
                  <p className="font-medium text-foreground">
                    {formatMoney(pickup.doorDiscount.amount, pickup.currency)} off · approved by{" "}
                    {pickup.doorDiscount.approvedByAdminName ?? "an admin"} · {pickup.doorDiscount.reason}
                  </p>
                </div>
              )}
              {pickup.doorSurcharge && (
                <div className="sm:col-span-2">
                  <p className="text-muted-foreground">Added at pickup</p>
                  <p className="font-medium text-foreground">
                    {formatMoney(pickup.doorSurcharge.amount, pickup.currency)} added · approved by{" "}
                    {pickup.doorSurcharge.approvedByAdminName ?? "an admin"} · {pickup.doorSurcharge.reason}
                  </p>
                </div>
              )}
              {pickup.paymentReference && (
                <div>
                  <p className="text-muted-foreground">Reference</p>
                  <p className="font-medium text-foreground">{pickup.paymentReference}</p>
                </div>
              )}
            </CardContent>
          </Card>
        )}


      </DetailLayout>
    </div>
  );
}
