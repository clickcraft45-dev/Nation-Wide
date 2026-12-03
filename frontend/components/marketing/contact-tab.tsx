import type { CSSProperties, ReactNode } from "react";
import { MessageCircle, Phone } from "lucide-react";
import { CONTACT_PHONE, CONTACT_WHATSAPP, WHATSAPP_GREETING } from "@/lib/constants/contact";
import { cn } from "@/lib/utils/cn";

const digits = (n: string) => n.replace(/[^\d]/g, "");

/**
 * Call and WhatsApp as two parcel tags hanging on twine from the bottom edge of the pinned
 * navbar. Rendered inside the fixed header, so they ride with the bar while the page scrolls and
 * never cover the content a visitor is reading the way a floating bubble in the corner does.
 *
 * The strings are different lengths so the pair reads as hung by hand, not laid out on a grid.
 * They settle with one small swing on load and sway when hovered; both stop for
 * prefers-reduced-motion (see .hang-tag in globals.css).
 */
export function ContactTab({ className }: { className?: string }) {
  const whatsappHref = `https://wa.me/${digits(CONTACT_WHATSAPP)}?text=${encodeURIComponent(WHATSAPP_GREETING)}`;

  return (
    <div
      role="group"
      aria-label="Talk to us"
      className={cn(
        "pointer-events-none absolute right-3 top-full flex items-start gap-2.5 sm:right-6 sm:gap-3",
        className,
      )}
    >
      <HangingTag
        drop={12}
        delayMs={0}
        href={`tel:${CONTACT_PHONE.replace(/\s+/g, "")}`}
        ariaLabel={`Call us on ${CONTACT_PHONE}`}
        icon={<Phone className="h-4 w-4" aria-hidden />}
        label="Call us"
        note={CONTACT_PHONE}
        tone="paper"
      />
      <HangingTag
        drop={26}
        delayMs={140}
        href={whatsappHref}
        external
        ariaLabel="Message us on WhatsApp (opens WhatsApp)"
        icon={<MessageCircle className="h-4 w-4" aria-hidden />}
        label="WhatsApp"
        note="Chat with us"
        tone="ink"
      />
    </div>
  );
}

function HangingTag({
  drop,
  delayMs,
  href,
  external = false,
  ariaLabel,
  icon,
  label,
  note,
  tone,
}: {
  /** How far below the bar the tag hangs, in px: the length of its string. */
  drop: number;
  delayMs: number;
  href: string;
  external?: boolean;
  ariaLabel: string;
  icon: ReactNode;
  label: string;
  note: string;
  tone: "paper" | "ink";
}) {
  const ink = tone === "ink";
  return (
    <div
      className="hang-tag flex flex-col items-center"
      style={{ animationDelay: `${delayMs}ms` } as CSSProperties}
    >
      {/* The pin the string is tied to, set into the bar's bottom edge. */}
      <span
        aria-hidden
        className="-mt-[3px] h-1.5 w-1.5 rounded-full bg-zinc-500 shadow-[0_0_0_2px_rgba(255,255,255,0.85)]"
      />
      {/* Twine: a loose curve, dashed so it reads as twisted cord rather than a wire. */}
      <svg aria-hidden width="8" height={drop} viewBox={`0 0 8 ${drop}`} className="relative z-10 block overflow-visible">
        <path
          d={`M4 0 C 6 ${drop * 0.35}, 2 ${drop * 0.65}, 4 ${drop + 11}`}
          fill="none"
          stroke="#a1a1aa"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="2.4 1.3"
        />
      </svg>
      <a
        href={href}
        aria-label={ariaLabel}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className={cn(
          "pointer-events-auto relative flex min-h-11 flex-col items-stretch overflow-hidden rounded-[10px] rounded-t-[18px] pt-4 text-sm font-medium",
          "shadow-[0_12px_22px_-14px_rgba(11,11,12,0.55)] transition-[transform,opacity] duration-150 active:scale-95 motion-reduce:transition-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          ink
            ? "bg-foreground text-background hover:opacity-90"
            : "bg-card text-foreground ring-1 ring-border hover:bg-muted",
        )}
      >
        {/* The tag's reinforced eyelet, where the string passes through. */}
        <span
          aria-hidden
          className={cn(
            "absolute left-1/2 top-1.5 h-2.5 w-2.5 -translate-x-1/2 rounded-full",
            ink
              ? "bg-background/90 shadow-[0_0_0_2px_rgba(255,255,255,0.35)]"
              : "bg-background shadow-[0_0_0_2px_#d4d4d8,inset_0_1px_1px_rgba(11,11,12,0.25)]",
          )}
        />
        <span className="flex items-center gap-2 px-4 pb-1.5">
          {icon}
          {label}
        </span>
        {/* Perforation, then the small print, like the stub of a waybill tag. */}
        <span
          aria-hidden
          className={cn(
            "mx-3 hidden border-t border-dashed pt-1 pb-1.5 text-center font-mono text-[10px] leading-none tracking-wide sm:block",
            ink ? "border-background/25 text-background/70" : "border-border text-muted-foreground",
          )}
        >
          {note}
        </span>
        {/* Airmail edge. */}
        <span
          aria-hidden
          className="h-1 w-full"
          style={{
            backgroundImage: ink
              ? "repeating-linear-gradient(135deg, var(--brand-red-bright) 0 5px, transparent 5px 10px, #fafafa 10px 15px, transparent 15px 20px)"
              : "repeating-linear-gradient(135deg, var(--brand-red) 0 5px, transparent 5px 10px, var(--brand-navy) 10px 15px, transparent 15px 20px)",
          }}
        />
      </a>
    </div>
  );
}
