"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import type { CustomerErasurePreviewDto, StaffErasurePreviewDto } from "@nationwide/shared-types";
import { apiClient, errorMessage } from "@/lib/api-client";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";

type Preview = CustomerErasurePreviewDto | StaffErasurePreviewDto;

const norm = (v: string) => v.trim().replace(/\s+/g, " ").toLowerCase();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a customer erasure takes with it, as a list of the non-zero counts. */
function customerLines(p: CustomerErasurePreviewDto): string[] {
  const e = p.erased;
  return [
    e.orders && plural(e.orders, "order"),
    e.quotes && plural(e.quotes, "quote"),
    e.pickups && plural(e.pickups, "pickup"),
    e.shipments && plural(e.shipments, "shipment", "shipments and their tracking"),
    e.receipts && plural(e.receipts, "receipt"),
    e.onlinePayments && plural(e.onlinePayments, "online payment"),
    e.reviews && plural(e.reviews, "review"),
    e.photos && plural(e.photos, "photo", "photos, KYC included"),
  ].filter((line): line is string => Boolean(line));
}

/**
 * Force delete: erases an account and everything recorded against it, except GST tax invoices,
 * which stay on the GST Invoices page under the name they were issued to. The admin sees what will
 * go before anything does, and types the account's name to confirm.
 */
export function ForceDeleteDialog({
  kind,
  id,
  trigger,
  onDeleted,
}: {
  kind: "customer" | "staff";
  id: string;
  trigger: ReactNode;
  onDeleted: () => void;
}) {
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const base = kind === "customer" ? `/customers/${id}/force-delete` : `/admin/users/${id}/force-delete`;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Resetting for a fresh open, then a one-shot fetch: not a subscription to external state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPreview(null);
    setLoadError(null);
    setTyped("");
    apiClient
      .get<Preview>(base)
      .then((p) => !cancelled && setPreview(p))
      .catch((err) => !cancelled && setLoadError(errorMessage(err, "Couldn't load what would be deleted.")));
    return () => {
      cancelled = true;
    };
  }, [open, base]);

  const matches = preview ? norm(typed) !== "" && norm(typed) === norm(preview.confirmWith) : false;

  async function forceDelete() {
    if (!preview || !matches) return;
    setIsDeleting(true);
    try {
      await apiClient.post(base, { confirm: typed });
      showToast({ variant: "success", title: `${preview.name} was permanently deleted` });
      setOpen(false);
      onDeleted();
    } catch (err) {
      showToast({ variant: "error", title: errorMessage(err, "Couldn't delete the account.") });
    } finally {
      setIsDeleting(false);
    }
  }

  const lines =
    preview && "erased" in preview
      ? customerLines(preview)
      : preview
        ? [
            preview.auditEntries ? plural(preview.auditEntries, "activity log entry", "activity log entries") : null,
          ].filter((line): line is string => Boolean(line))
        : [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      {open && (
        <DialogContent
          title={preview ? `Force delete ${preview.name}?` : "Force delete"}
          description="This cannot be undone."
        >
          {loadError ? (
            <p className="text-sm text-danger">{loadError}</p>
          ) : !preview ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="space-y-4 text-sm">
              <div className="flex gap-3 rounded-lg border border-danger-border bg-danger-bg p-3 text-danger">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <div className="space-y-1">
                  <p className="font-medium">
                    The account {lines.length > 0 ? "and everything below are" : "is"} erased for good:
                  </p>
                  {lines.length > 0 && (
                    <ul className="list-disc space-y-0.5 pl-4">
                      {lines.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {"erased" in preview ? (
                <p className="text-muted-foreground">
                  {preview.invoicesKept > 0
                    ? `${plural(preview.invoicesKept, "GST invoice")} ${preview.invoicesKept === 1 ? "is" : "are"} kept, as tax records must be. ${preview.invoicesKept === 1 ? "It stays" : "They stay"} on the GST Invoices page under the name ${preview.invoicesKept === 1 ? "it was" : "they were"} issued to.`
                    : "There are no GST invoices to keep."}
                </p>
              ) : (
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                  <li>Orders, payments and invoices they handled stay; their name is taken off them.</li>
                  {preview.activePickupsReturned > 0 && (
                    <li>
                      {plural(preview.activePickupsReturned, "pickup")} they were still on{" "}
                      {preview.activePickupsReturned === 1 ? "goes" : "go"} back to the assignment queue.
                    </li>
                  )}
                  {preview.recordsReattributed > 0 && (
                    <li>
                      {plural(preview.recordsReattributed, "rate card, expense or link", "rate cards, expenses or links")}{" "}
                      they created will show you as the author, since those records must name one.
                    </li>
                  )}
                </ul>
              )}

              <div className="space-y-1.5">
                <Label htmlFor={`force-delete-${id}`}>
                  Type <span className="font-semibold text-foreground">{preview.confirmWith}</span> to confirm
                </Label>
                <Input
                  id={`force-delete-${id}`}
                  value={typed}
                  autoComplete="off"
                  onChange={(e) => setTyped(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void forceDelete();
                  }}
                />
              </div>
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="secondary" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="danger"
              size="sm"
              disabled={!matches || isDeleting}
              isLoading={isDeleting}
              onClick={forceDelete}
            >
              Force delete
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
