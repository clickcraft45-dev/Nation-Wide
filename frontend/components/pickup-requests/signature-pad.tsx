"use client";

import { useCallback, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { Eraser, PenLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  INK_WIDTH,
  drawStrokes,
  exportSignature,
  hasEnoughInk,
  type Stroke,
} from "@/components/pickup-requests/signature-strokes";

export interface SignaturePadProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The text being accepted, from the server; null while it loads. */
  terms: string | null;
  /** Why the terms could not be loaded; signing is blocked until they are. */
  termsError: string | null;
  /** Who is expected to sign: the pickup contact. They can correct it. */
  defaultName: string;
  /** Saves the drawing. Rejects with a message to show on the pad. */
  onSign: (signature: Blob, signedByName: string) => Promise<void>;
}

/**
 * A full white screen the customer signs on with a finger or stylus, under the terms they are
 * accepting. The partner hands the phone over, so it is plain and large: the terms to read, their
 * name, a wide box to sign in and one button. White, because that is what paper looks like and
 * the ink reads in daylight.
 */
export function SignaturePad({ open, onOpenChange, terms, termsError, defaultName, onSign }: SignaturePadProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Content
          // Signing starts with a finger on the pad, never with the keyboard sliding up.
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="fixed inset-0 z-50 flex flex-col overscroll-contain bg-white text-[#0b0b0c] focus:outline-none"
        >
          {/* Mounted only while open, so every opening starts on a clean pad. */}
          {open && (
            <PadBody
              terms={terms}
              termsError={termsError}
              defaultName={defaultName}
              onSign={onSign}
            />
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

function PadBody({ terms, termsError, defaultName, onSign }: Omit<SignaturePadProps, "open" | "onOpenChange">) {
  const nameId = useId();
  const [name, setName] = useState(defaultName);
  const [hasInk, setHasInk] = useState(false);
  const [tooShort, setTooShort] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<Stroke[]>([]);
  const drawingRef = useRef<number | null>(null); // the pointer currently drawing
  const frameRef = useRef<number | null>(null);

  const redraw = useCallback(() => {
    frameRef.current = null;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const ratio = window.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawStrokes(ctx, strokesRef.current, INK_WIDTH);
  }, []);

  const scheduleRedraw = useCallback(() => {
    if (frameRef.current === null) frameRef.current = requestAnimationFrame(redraw);
  }, [redraw]);

  // The canvas backing store follows its box at the screen's pixel density, so the ink is sharp,
  // and is redrawn when the phone turns.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      redraw();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [redraw]);

  function pointAt(event: { clientX: number; clientY: number }) {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function handleDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    // One finger signs; a second touch (a palm, a thumb holding the phone) is ignored.
    if (drawingRef.current !== null || saving) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingRef.current = event.pointerId;
    strokesRef.current = [...strokesRef.current, [pointAt(event)]];
    setTooShort(false);
    scheduleRedraw();
  }

  function handleMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (drawingRef.current !== event.pointerId) return;
    const stroke = strokesRef.current[strokesRef.current.length - 1];
    // Coalesced events carry the samples between frames: without them a quick loop is jagged.
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length ? samples : [event.nativeEvent]) stroke.push(pointAt(sample));
    scheduleRedraw();
  }

  function handleUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (drawingRef.current !== event.pointerId) return;
    drawingRef.current = null;
    setHasInk(strokesRef.current.length > 0);
  }

  function clear() {
    strokesRef.current = [];
    setHasInk(false);
    setTooShort(false);
    setError(null);
    scheduleRedraw();
  }

  async function submit() {
    if (!hasEnoughInk(strokesRef.current)) {
      setTooShort(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const blob = await exportSignature(strokesRef.current);
      await onSign(blob, name.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "The signature was not saved. Try again.");
      setSaving(false);
    }
  }

  const ready = terms !== null && !termsError;
  const nameMissing = !name.trim();

  return (
    <>
      <header className="flex items-start justify-between gap-3 border-b border-zinc-200 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0">
          <RadixDialog.Title className="text-lg font-semibold">Sign to accept the terms</RadixDialog.Title>
          <RadixDialog.Description className="text-sm text-zinc-600">
            Read the terms below, then sign in the white box with your finger.
          </RadixDialog.Description>
        </div>
        <RadixDialog.Close
          aria-label="Close without signing"
          disabled={saving}
          className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-zinc-600 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-zinc-200 disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden />
        </RadixDialog.Close>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-3">
        <section
          aria-label="Terms you are accepting"
          tabIndex={0}
          className="max-h-[30dvh] shrink-0 overflow-y-auto rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {termsError ? (
            <p role="alert" className="text-danger">
              {termsError}
            </p>
          ) : terms === null ? (
            <p className="flex items-center gap-2 text-zinc-600">
              <Spinner size="sm" /> Loading the terms…
            </p>
          ) : (
            <p className="whitespace-pre-line">{terms}</p>
          )}
        </section>

        <div className="shrink-0 space-y-1">
          <Label htmlFor={nameId}>Name of the person signing</Label>
          <Input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            maxLength={100}
            enterKeyHint="done"
            className="h-11"
          />
        </div>

        <div className="relative min-h-[180px] flex-1 overflow-hidden rounded-xl border-2 border-dashed border-zinc-300 bg-white">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="Signature box. Sign here with your finger or a stylus."
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={handleUp}
            onPointerCancel={handleUp}
            // No scrolling, zooming or pull-to-refresh while the finger is on the pad.
            className="absolute inset-0 h-full w-full cursor-crosshair touch-none select-none"
          />
          {/* The signing line, as on paper. Under the canvas in effect: it never takes a touch. */}
          <div aria-hidden className="pointer-events-none absolute inset-x-6 bottom-12 flex items-end gap-2 border-b border-zinc-400">
            <span className="pb-0.5 text-lg leading-none text-zinc-400">×</span>
          </div>
          {!hasInk && (
            <p aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-base text-zinc-400">
              <PenLine className="h-5 w-5" /> Sign here
            </p>
          )}
        </div>

        <div aria-live="polite" className="min-h-5 shrink-0 text-sm">
          {tooShort && <p className="text-warning">That is too short to be a signature. Please sign your name.</p>}
          {error && <p className="text-danger">{error}</p>}
        </div>
      </div>

      <footer className="flex shrink-0 gap-3 border-t border-zinc-200 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        <Button type="button" variant="secondary" size="lg" onClick={clear} disabled={!hasInk || saving}>
          <Eraser className="h-4 w-4" aria-hidden />
          Clear
        </Button>
        <Button
          type="button"
          size="lg"
          className="flex-1"
          onClick={submit}
          disabled={!ready || !hasInk || nameMissing}
          isLoading={saving}
        >
          Accept and sign
        </Button>
      </footer>
    </>
  );
}
