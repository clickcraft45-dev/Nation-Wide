"use client";

import { ChevronDown, ChevronUp, Maximize2, Minimize2 } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export interface PanelState {
  collapsed: boolean;
  enlarged: boolean;
  onToggleCollapse: () => void;
  onToggleEnlarge: () => void;
}

const BUTTON =
  "inline-flex h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-[color,background-color,transform] hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100 sm:h-9 sm:w-9";

/**
 * Collapse and enlarge, for the builder cards on the GST Invoices page. Collapsing only hides the
 * card's body (it stays mounted), so a half-filled invoice survives being folded away.
 */
export function PanelControls({
  title,
  bodyId,
  collapsed,
  enlarged,
  onToggleCollapse,
  onToggleEnlarge,
  className,
}: PanelState & { title: string; bodyId: string; className?: string }) {
  return (
    <div className={cn("flex shrink-0 items-center gap-1", className)}>
      <button
        type="button"
        className={BUTTON}
        onClick={onToggleEnlarge}
        aria-pressed={enlarged}
        aria-label={enlarged ? `Restore ${title} to its normal size` : `Enlarge ${title}`}
        title={enlarged ? "Restore size" : "Enlarge"}
      >
        {enlarged ? <Minimize2 className="h-4 w-4" aria-hidden /> : <Maximize2 className="h-4 w-4" aria-hidden />}
      </button>
      <button
        type="button"
        className={BUTTON}
        onClick={onToggleCollapse}
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
        title={collapsed ? "Expand" : "Collapse"}
      >
        {collapsed ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronUp className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}
