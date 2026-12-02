"use client";

import { useEffect, useState } from "react";
import type { AnnouncementDto } from "@nationwide/shared-types";
import { API_BASE_URL } from "@/lib/api-client";

/** Height of the strip in px, so the navbar can reserve the same room in the page. */
export const TICKER_HEIGHT = 36;

/** How often an open page checks for rolling text published or deleted since it loaded. */
const REFRESH_MS = 60_000;

/**
 * Every live "Rolling text" line an admin published under Events and offers. Fetched in the
 * browser, like the site banner, so pages stay static.
 *
 * Kept live, not fetched once: a tab left open would otherwise keep rolling a deleted line, and
 * never show a new one, until it was reloaded. It refetches every minute and as soon as the tab
 * is looked at again.
 */
export function useTickerLines(): string[] {
  const [lines, setLines] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;

    function load() {
      // no-store: the browser must ask the server, never answer from its own HTTP cache.
      fetch(`${API_BASE_URL}/announcements?kind=TICKER`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((rows: AnnouncementDto[] | null) => {
          // A failed check keeps what is showing rather than blanking the strip.
          if (cancelled || !rows) return;
          const next = rows.map((r) => r.title.trim()).filter(Boolean);
          // Same text, same array: a new one would re-render and restart the roll every minute.
          setLines((prev) => (prev.join("\n") === next.join("\n") ? prev : next));
        })
        .catch(() => {});
    }

    function onVisible() {
      if (document.visibilityState === "visible") load();
    }

    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return lines;
}

/**
 * The rolling text strip, scrolled right to left. It lives inside the pinned navbar, so it stays
 * attached to the bar on every page. Renders nothing until there is something to say.
 */
export function TickerStrip({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;

  // Repeat short content so one copy is always wider than the screen; the second copy (hidden
  // from screen readers) is what makes the -50% loop seamless.
  const totalChars = lines.join("").length;
  const repeat = Math.max(1, Math.ceil(160 / Math.max(totalChars, 1)));
  const run = Array.from({ length: repeat }, () => lines).flat();
  // Roughly constant reading speed whatever the length: about 7 characters a second.
  const seconds = Math.min(120, Math.max(18, (totalChars * repeat) / 7));

  const track = (hidden: boolean) => (
    <ul
      key={hidden ? "copy" : "main"}
      aria-hidden={hidden || undefined}
      className="ticker-track animate-ticker flex shrink-0 items-center"
      style={{ animationDuration: `${seconds}s` }}
    >
      {run.map((line, i) => (
        <li key={i} className="flex shrink-0 items-center whitespace-nowrap">
          <span className="px-6">{line}</span>
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-white/40" />
        </li>
      ))}
    </ul>
  );

  return (
    <section
      aria-label="Announcements"
      className="ticker relative overflow-hidden bg-[#0b0b0c] text-white"
    >
      <div className="ticker-viewport flex items-center text-[13px] font-medium" style={{ height: TICKER_HEIGHT }}>
        {track(false)}
        {track(true)}
      </div>
    </section>
  );
}
