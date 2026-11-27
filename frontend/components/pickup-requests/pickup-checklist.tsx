import { Check, Minus, ShieldCheck, Wine } from "lucide-react";
import type { PickupRequestDto } from "@nationwide/shared-types";
import { cn } from "@/lib/utils/cn";

type Checklist = Pick<
  PickupRequestDto,
  | "parcelPackedProperly"
  | "weightVerifiedFlag"
  | "restrictedItemsChecked"
  | "documentsVerified"
  | "isFragile"
  | "insuranceRequired"
  | "acceptanceRemarks"
>;

/** The checks the partner ticks before completing a pickup, worded as they see them. */
const CHECKS: [keyof Checklist, string][] = [
  ["parcelPackedProperly", "Parcel packed properly"],
  ["weightVerifiedFlag", "Weight verified"],
  ["restrictedItemsChecked", "Restricted items checked"],
  ["documentsVerified", "Documents verified"],
];

/** Whether the partner has completed the pickup's checklist at all (every flag is null before). */
export function hasChecklist(pickup: Checklist): boolean {
  return [...CHECKS.map(([key]) => key), "isFragile", "insuranceRequired"].some(
    (key) => pickup[key as keyof Checklist] !== null && pickup[key as keyof Checklist] !== undefined,
  );
}

/**
 * What the partner marked when they completed the pickup: how the parcel must be handled
 * (fragile, insured) first, since that changes what happens to it next, then the checks they
 * ticked and their remarks. Renders nothing before the pickup is completed.
 */
export function PickupChecklist({ pickup, className }: { pickup: Checklist; className?: string }) {
  if (!hasChecklist(pickup)) return null;

  const handling = [
    pickup.isFragile ? { label: "Fragile, handle with care", icon: Wine } : null,
    pickup.insuranceRequired ? { label: "Insurance required", icon: ShieldCheck } : null,
  ].filter((tag): tag is { label: string; icon: typeof Wine } => tag !== null);

  return (
    <div className={cn("space-y-3 text-sm", className)}>
      {handling.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Handling">
          {handling.map(({ label, icon: Icon }) => (
            <li
              key={label}
              className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-3 py-1 text-xs font-semibold text-background"
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {label}
            </li>
          ))}
        </ul>
      )}

      <div>
        <p className="mb-1 text-muted-foreground">Partner&apos;s checklist</p>
        <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {CHECKS.map(([key, label]) => {
            const done = pickup[key] === true;
            return (
              <li key={key} className="flex items-center gap-2">
                {done ? (
                  <Check className="h-4 w-4 shrink-0 text-foreground" aria-hidden />
                ) : (
                  <Minus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className={done ? "text-foreground" : "text-muted-foreground"}>
                  {label}
                  {!done && <span className="sr-only"> (not ticked)</span>}
                </span>
                {!done && <span className="text-xs text-muted-foreground">Not ticked</span>}
              </li>
            );
          })}
          {!pickup.isFragile && (
            <li className="flex items-center gap-2 text-muted-foreground">
              <Minus className="h-4 w-4 shrink-0" aria-hidden />
              Not fragile
            </li>
          )}
          {!pickup.insuranceRequired && (
            <li className="flex items-center gap-2 text-muted-foreground">
              <Minus className="h-4 w-4 shrink-0" aria-hidden />
              No insurance asked for
            </li>
          )}
        </ul>
      </div>

      {pickup.acceptanceRemarks && (
        <div>
          <p className="text-muted-foreground">Partner&apos;s remarks</p>
          <p className="text-foreground">{pickup.acceptanceRemarks}</p>
        </div>
      )}
    </div>
  );
}
