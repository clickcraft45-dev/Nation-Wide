"use client";

import { cn } from "@/lib/utils/cn";

/**
 * An on/off control that applies immediately (no Save button), as a native button with
 * role="switch". The hit area is 44px tall even though the track is smaller, so it stays easy
 * to tap; `isLoading` dims it and blocks a second tap while the change is being saved.
 */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  isLoading,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Read by screen readers; the visible label usually sits in a column heading. */
  label: string;
  disabled?: boolean;
  isLoading?: boolean;
  className?: string;
}) {
  const inactive = disabled || isLoading;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={isLoading || undefined}
      disabled={inactive}
      onClick={() => onChange(!checked)}
      className={cn(
        "group inline-flex min-h-11 items-center rounded-full px-1 focus-visible:outline-none disabled:cursor-not-allowed",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors",
          "group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2",
          "group-active:opacity-80 group-disabled:opacity-50",
          isLoading && "animate-pulse",
          checked ? "border-foreground bg-foreground" : "border-border bg-muted",
        )}
      >
        <span
          className={cn(
            "inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none",
            checked ? "translate-x-5" : "translate-x-0.5",
          )}
        />
      </span>
    </button>
  );
}
