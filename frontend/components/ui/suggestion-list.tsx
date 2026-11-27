"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils/cn";

/** How long typing must pause before the suggestions are looked up. */
const DEBOUNCE_MS = 200;
const MAX_ROWS = 30;

/**
 * Saved records offered while a field is typed into, one per line with their details separated
 * by "|" (NAME | PIN | COUNTRY | PHONE | CITY | ADDRESS), as carrier entry screens show them.
 * Picking one hands the whole record back, so the caller fills every field from it.
 *
 * Attaches to an EXISTING input by id rather than rendering its own: the AWB sheet and the order
 * form each have their own field styling, and this sits beside them unchanged. Arrow keys move,
 * Enter picks, Escape closes. The list is portalled to <body> with pointer-events on, so it shows
 * above cards and dialogs alike.
 */
export function SuggestionList<T>({
  inputId,
  query,
  search,
  cells,
  onPick,
  minChars = 2,
  getKey,
}: {
  /** The id of the input this list belongs to. */
  inputId: string;
  /** What is typed in it now. */
  query: string;
  /** The matches for a query; called after typing pauses. */
  search: (query: string) => Promise<T[]> | T[];
  /** What a row shows, left to right; blanks are left out. */
  cells: (item: T) => (string | null | undefined)[];
  onPick: (item: T) => void;
  minChars?: number;
  getKey?: (item: T, index: number) => string;
}) {
  const listId = useId();
  const [items, setItems] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const focused = useRef(false);
  // The text a pick just wrote into the field: not a new search, so the list stays closed.
  const picked = useRef<string | null>(null);
  const searchRef = useRef(search);
  // The latest search function, without making a new one restart the lookup.
  useEffect(() => {
    searchRef.current = search;
  });

  const typed = query.trim();
  const show = open && items.length > 0;

  // Look the query up once typing pauses.
  useEffect(() => {
    if (typed.length < minChars || picked.current === query) {
      // Clearing stale matches when the query no longer warrants a lookup.
      setItems([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      Promise.resolve(searchRef.current(typed))
        .then((found) => {
          if (cancelled) return;
          setItems(found.slice(0, MAX_ROWS));
          setActive(0);
          if (focused.current) setOpen(true);
        })
        .catch(() => !cancelled && setItems([]));
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [typed, query, minChars]);

  function pick(item: T) {
    picked.current = null;
    setOpen(false);
    setItems([]);
    onPick(item);
    // Whatever the pick writes into the field is the record's own name, not something to search.
    window.setTimeout(() => {
      const input = document.getElementById(inputId) as HTMLInputElement | null;
      picked.current = input?.value ?? null;
    }, 0);
  }

  // Keyboard and focus on the input itself, plus the combobox semantics it now has.
  useEffect(() => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (!input) return;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", listId);
    input.setAttribute("aria-expanded", String(show));
    if (show) input.setAttribute("aria-activedescendant", `${listId}-${active}`);
    else input.removeAttribute("aria-activedescendant");

    function onFocus() {
      focused.current = true;
      if (items.length > 0) setOpen(true);
    }
    function onBlur() {
      focused.current = false;
      // After a click on a row has landed (rows keep focus on mousedown anyway).
      window.setTimeout(() => setOpen(false), 120);
    }
    function onInput() {
      picked.current = null;
    }
    function onKeyDown(e: KeyboardEvent) {
      if (!show) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((i) => Math.min(items.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        pick(items[active]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    }
    input.addEventListener("focus", onFocus);
    input.addEventListener("blur", onBlur);
    input.addEventListener("input", onInput);
    input.addEventListener("keydown", onKeyDown, true);
    return () => {
      input.removeEventListener("focus", onFocus);
      input.removeEventListener("blur", onBlur);
      input.removeEventListener("input", onInput);
      input.removeEventListener("keydown", onKeyDown, true);
    };
  });

  // Placed under the input, as wide as the details need, kept on screen; follows scrolling.
  useLayoutEffect(() => {
    if (!show) return;
    function place() {
      const input = document.getElementById(inputId);
      if (!input) return;
      const rect = input.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 560), window.innerWidth - 16);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      setPos({ top: rect.bottom + 4, left, width });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [show, inputId]);

  // The active row stays in view while arrowing through a long list.
  useEffect(() => {
    if (show) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [active, show, listId]);

  if (!show || !pos) return null;

  return createPortal(
    <ul
      id={listId}
      role="listbox"
      aria-label="Suggestions"
      style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width, pointerEvents: "auto" }}
      className="glass-raised z-70 max-h-80 overflow-y-auto rounded-xl py-1 text-sm shadow-lg"
    >
      {items.map((item, i) => {
        const line = cells(item)
          .map((c) => (c ?? "").trim())
          .filter(Boolean)
          .join(" | ");
        return (
          <li
            key={getKey ? getKey(item, i) : `${i}-${line}`}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown, not click: the input keeps focus, so its blur does not close the list first.
            onMouseDown={(e) => {
              e.preventDefault();
              pick(item);
            }}
            onMouseEnter={() => setActive(i)}
            className={cn(
              "cursor-pointer truncate px-3 py-1.5 uppercase text-foreground",
              i === active ? "bg-foreground text-background" : "hover:bg-muted",
            )}
            title={line}
          >
            {line}
          </li>
        );
      })}
    </ul>,
    document.body,
  );
}
