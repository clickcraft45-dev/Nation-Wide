"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import type { AwbLabelDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { useAuth } from "@/state/auth-context";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { NativeSelect } from "@/components/ui/select";
import { AwbLabel } from "@/components/orders/awb-label";

/**
 * Where it prints. A4 by default, the office printer the counter uses: one label per sheet at
 * the top left, cut out and taped on. Or a 4 x 6 in thermal label exactly, for a label printer.
 */
const PAPER = {
  a4: { label: "A4 sheet", page: "A4", margin: "10mm" },
  label: { label: "4 × 6 in label", page: "100mm 150mm", margin: "0" },
} as const;
type Paper = keyof typeof PAPER;

/**
 * Our NationWide-branded AWB label for one booking, ready to print. It sits outside the admin
 * shell on purpose: the sidebar and top bar must not reach the printer. Print CSS below keeps
 * only the labels, each on its own 100 x 150 mm page.
 */
export default function AwbLabelPage() {
  const { id } = useParams<{ id: string }>();
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [label, setLabel] = useState<AwbLabelDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [perPiece, setPerPiece] = useState(false);
  const [paper, setPaper] = useState<Paper>("a4");

  const isStaff = user && user.role !== "CUSTOMER" && user.role !== "PICKUP_PARTNER";

  useEffect(() => {
    if (isLoading) return;
    if (!user) router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    else if (!isStaff) router.replace("/");
  }, [isLoading, user, isStaff, router, pathname]);

  useEffect(() => {
    if (!isStaff) return;
    let cancelled = false;
    apiClient
      .get<AwbLabelDto>(`/admin/awb/bookings/${id}/print-data`)
      .then((l) => !cancelled && setLabel(l))
      .catch((err) => !cancelled && setError(errorMessage(err, "Couldn't load this label.")));
    return () => {
      cancelled = true;
    };
  }, [id, isStaff]);

  const copies = label && perPiece ? label.pieces : 1;

  return (
    <main className="min-h-dvh bg-muted/40 px-4 py-6 print:bg-white print:p-0">
      <style>{`
        @page { size: ${PAPER[paper].page}; margin: ${PAPER[paper].margin}; }
        @media print {
          body * { visibility: hidden; }
          .awb-print-root, .awb-print-root * { visibility: visible; }
          .awb-print-root { position: absolute; inset: 0 auto auto 0; }
          .awb-label { ${paper === "a4" ? "/* the border is the cutting line */" : "border: 0;"} break-after: page; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
          .awb-label:last-child { break-after: auto; }
        }
      `}</style>

      <div className="mx-auto mb-5 flex max-w-xl flex-wrap items-center gap-3 print:hidden">
        <Link
          href="/admin/orders"
          onClick={(e) => {
            // Back to the order the label was opened from; a fresh tab goes to the orders list.
            if (window.history.length > 1) {
              e.preventDefault();
              router.back();
            }
          }}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back
        </Link>
        <h1 className="text-base font-semibold text-foreground">
          AWB label{label ? <span className="ml-1.5 font-mono">{label.awbNo}</span> : null}
        </h1>
        {label && (
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <label htmlFor="awb-label-paper" className="sr-only">
              Paper
            </label>
            <NativeSelect
              id="awb-label-paper"
              value={paper}
              onChange={(e) => setPaper(e.target.value as Paper)}
              className="w-auto"
            >
              {(Object.keys(PAPER) as Paper[]).map((p) => (
                <option key={p} value={p}>
                  {PAPER[p].label}
                </option>
              ))}
            </NativeSelect>
            {label.pieces > 1 && (
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={perPiece}
                  onChange={(e) => setPerPiece(e.target.checked)}
                  className="h-4 w-4 accent-foreground"
                />
                One per piece ({label.pieces})
              </label>
            )}
            <Button type="button" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden /> Print {copies > 1 ? `${copies} labels` : "label"}
            </Button>
          </div>
        )}
        {label && (
          <p className="w-full text-xs text-muted-foreground">
            NationWide&apos;s own label for this AWB. The provider&apos;s AWB print and the carrier&apos;s label
            still travel with the parcel: get them from the booking on the order page.
          </p>
        )}
      </div>

      {error ? (
        <p role="alert" className="mx-auto max-w-xl rounded-lg border border-border bg-background px-4 py-3 text-sm text-danger">
          {error}
        </p>
      ) : !label ? (
        <div className="flex justify-center py-16" aria-live="polite">
          <Spinner size="md" className="text-muted-foreground" />
          <span className="sr-only">Loading label</span>
        </div>
      ) : (
        <div className="awb-print-root flex flex-col items-center gap-6 print:gap-0">
          {Array.from({ length: copies }, (_, i) => (
            <AwbLabel
              key={i}
              label={label}
              piece={copies > 1 ? i + 1 : undefined}
              of={copies > 1 ? copies : undefined}
            />
          ))}
        </div>
      )}
    </main>
  );
}
