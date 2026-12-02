"use client";

import { useEffect, useState } from "react";
import { PenLine } from "lucide-react";
import type {
  PickupRequestDto,
  PickupSignatureDto,
  PickupSignatureSummaryDto,
  SignatureTermsDto,
} from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { SignaturePad } from "@/components/pickup-requests/signature-pad";

function rupees(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function signedWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * A customer's signature as kept: the drawing on white, who signed, when and for how much, and
 * the exact terms they were shown. The drawing comes as a five-minute link fetched on demand.
 */
export function PickupSignatureView({
  apiBase,
  pickupId,
  signature,
  payableAmount,
  showTerms = false,
}: {
  apiBase: string;
  pickupId: string;
  signature: PickupSignatureSummaryDto;
  /** The price now, to say what a stale signature no longer covers. */
  payableAmount?: number;
  showTerms?: boolean;
}) {
  // Keyed by signedAt: a new signature drops the old record instead of showing it while loading.
  const [record, setRecord] = useState<{ for: string; data: PickupSignatureDto | null; error: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<PickupSignatureDto>(`${apiBase}/${pickupId}/signature`)
      .then((data) => !cancelled && setRecord({ for: signature.signedAt, data, error: false }))
      .catch(() => !cancelled && setRecord({ for: signature.signedAt, data: null, error: true }));
    return () => {
      cancelled = true;
    };
  }, [apiBase, pickupId, signature.signedAt, attempt]);

  const current = record?.for === signature.signedAt ? record : null;

  return (
    <div className="space-y-2">
      <div className="flex h-28 items-center justify-center overflow-hidden rounded-xl border border-border bg-white">
        {current?.data?.url ? (
          // A presigned S3 link: next/image would need the bucket host configured, for no gain here.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={current.data.url}
            alt={`Signature of ${signature.signedByName}`}
            className="h-full w-full object-contain p-2"
          />
        ) : current?.error || (current && !current.data?.url) ? (
          <p className="px-3 text-center text-sm text-muted-foreground">
            The signature image could not be loaded.{" "}
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="font-medium text-foreground underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
            >
              Try again
            </button>
          </p>
        ) : (
          <Skeleton className="h-full w-full rounded-none" />
        )}
      </div>

      <p className="text-sm text-muted-foreground">
        Signed by <span className="font-medium text-foreground">{signature.signedByName}</span> on{" "}
        {signedWhen(signature.signedAt)}
        {signature.amount != null && <> for {rupees(signature.amount)}</>}
      </p>

      {signature.stale && (
        <p className="text-sm font-medium text-warning">
          The price changed{payableAmount != null ? ` to ${rupees(payableAmount)}` : ""} after this signature, so
          it no longer covers it.
        </p>
      )}

      {showTerms && current?.data?.terms && (
        <details className="group rounded-lg text-sm">
          <summary className="cursor-pointer select-none rounded-sm py-1 font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Terms they accepted
          </summary>
          <p className="mt-1 whitespace-pre-line rounded-lg border border-border bg-muted/40 px-3 py-2 text-muted-foreground">
            {current.data.terms}
          </p>
        </details>
      )}
    </div>
  );
}

/**
 * The signing step before a pickup is completed, at the door or at the warehouse counter. The
 * partner (or counter staff) hands the screen over; the customer reads the terms, which include
 * the amount, and signs. Completing the pickup waits for it.
 */
export function SignatureStep({
  apiBase,
  pickup,
  onChange,
  atWarehouse,
}: {
  apiBase: string;
  pickup: PickupRequestDto;
  onChange: (pickup: PickupRequestDto) => void;
  atWarehouse: boolean;
}) {
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [terms, setTerms] = useState<SignatureTermsDto | null>(null);
  const [termsError, setTermsError] = useState<string | null>(null);

  function openPad() {
    setTerms(null);
    setTermsError(null);
    setOpen(true);
    // Fetched every time: the amount in them must be today's price, not the one when the page opened.
    apiClient
      .get<SignatureTermsDto>(`${apiBase}/${pickup.id}/signature-terms`)
      .then(setTerms)
      .catch((err) => setTermsError(errorMessage(err, "Couldn't load the terms. Check the connection and try again.")));
  }

  async function sign(blob: Blob, signedByName: string) {
    const form = new FormData();
    form.append("file", blob, "signature.png");
    form.append("signedByName", signedByName);
    try {
      onChange(await apiClient.postForm<PickupRequestDto>(`${apiBase}/${pickup.id}/signature`, form));
    } catch (err) {
      throw new Error(errorMessage(err, "The signature was not saved. Check the connection and try again."));
    }
    setOpen(false);
    showToast({ variant: "success", title: "Signature saved" });
  }

  const signature = pickup.signature;
  const handOver = atWarehouse
    ? "Turn the screen to the customer. They read the terms and sign with a finger."
    : "Hand the phone to the customer. They read the terms and sign with a finger.";

  return (
    <>
      {signature ? (
        <div className="space-y-3">
          <PickupSignatureView
            apiBase={apiBase}
            pickupId={pickup.id}
            signature={signature}
            payableAmount={pickup.payableAmount}
          />
          <Button
            type="button"
            variant={signature.stale ? "primary" : "secondary"}
            size="lg"
            className="w-full"
            onClick={openPad}
          >
            <PenLine className="h-4 w-4" aria-hidden />
            {signature.stale ? "Ask the customer to sign again" : "Sign again"}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{handOver}</p>
          <Button type="button" size="lg" className="w-full" onClick={openPad}>
            <PenLine className="h-5 w-5" aria-hidden />
            Customer signs
          </Button>
        </div>
      )}

      <SignaturePad
        open={open}
        onOpenChange={setOpen}
        terms={terms?.terms ?? null}
        termsError={termsError}
        defaultName={signature?.signedByName || pickup.pickupContactName}
        onSign={sign}
      />
    </>
  );
}
