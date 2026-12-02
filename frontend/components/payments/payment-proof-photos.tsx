"use client";

import { useEffect, useState } from "react";
import type { OrderDto, PaymentProofPhotoDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";

const SOURCE_LABEL: Record<PaymentProofPhotoDto["source"], string> = {
  ADMIN: "Attached on Mark paid",
  PICKUP: "Taken by the pickup partner",
};

/**
 * Every proof of payment for one order: the photo attached on Mark paid and the UPI screenshots
 * the pickup partner took at the door. The links last five minutes, so they are fetched each
 * time the viewer opens rather than kept.
 */
export function PaymentProofPhotos({
  order,
  onClose,
}: {
  order: OrderDto | null;
  onClose: () => void;
}) {
  // Keyed by order, so opening another order shows "Loading" instead of the last one's photos.
  const [loaded, setLoaded] = useState<{ orderId: string; photos?: PaymentProofPhotoDto[]; error?: string } | null>(
    null,
  );
  const orderId = order?.id;
  const current = loaded?.orderId === orderId ? loaded : null;
  const photos = current?.photos ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    apiClient
      .get<PaymentProofPhotoDto[]>(`/admin/orders/${orderId}/payment-proofs`)
      .then((list) => !cancelled && setLoaded({ orderId, photos: list }))
      .catch(
        (err) => !cancelled && setLoaded({ orderId, error: errorMessage(err, "Couldn't load the payment photos.") }),
      );
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  return (
    <Dialog open={order !== null} onOpenChange={(open) => !open && onClose()}>
      {order && (
        <DialogContent
          title="Payment proof"
          description={order.customerName ? `${order.customerName}, order ${order.id.slice(0, 8)}` : `Order ${order.id.slice(0, 8)}`}
          className="max-w-2xl"
        >
          {error ? (
            <p className="text-sm text-danger">{error}</p>
          ) : photos === null ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Spinner className="h-4 w-4" /> Loading photos…
            </div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {photos.map((photo) => (
                <li key={photo.url} className="overflow-hidden rounded-lg border border-border">
                  <a
                    href={photo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived S3 link, not an optimisable asset */}
                    <img
                      src={photo.url}
                      alt={`${photo.label}, ${SOURCE_LABEL[photo.source].toLowerCase()}`}
                      className="h-64 w-full bg-muted object-contain"
                    />
                  </a>
                  <div className="px-3 py-2">
                    <p className="truncate text-sm font-medium text-foreground">{photo.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {SOURCE_LABEL[photo.source]}. Click to open full size.
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
