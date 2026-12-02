/** A point on the pad, in CSS pixels from its top-left corner. */
export interface InkPoint {
  x: number;
  y: number;
}

export type Stroke = InkPoint[];

/** How far the pen travelled, in CSS pixels: a tap or a stray touch is not a signature. */
export function inkLength(strokes: Stroke[]): number {
  let total = 0;
  for (const stroke of strokes) {
    for (let i = 1; i < stroke.length; i++) {
      total += Math.hypot(stroke[i].x - stroke[i - 1].x, stroke[i].y - stroke[i - 1].y);
    }
  }
  return total;
}

/** Below this the pad asks for a proper signature. About two short letters' worth of travel. */
export const MIN_INK_PX = 60;

export function hasEnoughInk(strokes: Stroke[]): boolean {
  return inkLength(strokes) >= MIN_INK_PX;
}

/** The box the ink sits in, or null for an empty pad. */
export function inkBounds(strokes: Stroke[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const stroke of strokes) {
    for (const p of stroke) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/**
 * Draws strokes as smooth curves: each segment bends through the midpoints between samples, so a
 * fast flourish sampled sparsely still looks like handwriting rather than a polyline.
 */
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], width: number): void {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = "#0b0b0c";
  ctx.fillStyle = "#0b0b0c";
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke[0].x, stroke[0].y, width / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(stroke[0].x, stroke[0].y);
    for (let i = 1; i < stroke.length - 1; i++) {
      const midX = (stroke[i].x + stroke[i + 1].x) / 2;
      const midY = (stroke[i].y + stroke[i + 1].y) / 2;
      ctx.quadraticCurveTo(stroke[i].x, stroke[i].y, midX, midY);
    }
    const last = stroke[stroke.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
}

/** Ink width on the pad, in CSS pixels: reads as a ballpoint pen on a phone screen. */
export const INK_WIDTH = 2.75;

/**
 * The signature as a PNG: cropped to the ink with a margin, on white (so it prints and shows the
 * same on any background), and at up to twice screen resolution but never over 1200px wide.
 */
export function exportSignature(strokes: Stroke[]): Promise<Blob> {
  const bounds = inkBounds(strokes);
  if (!bounds) return Promise.reject(new Error("Nothing to export"));
  const margin = 16;
  const width = bounds.maxX - bounds.minX + margin * 2;
  const height = bounds.maxY - bounds.minY + margin * 2;
  const scale = Math.min(2, 1200 / width);

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas is not available"));
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(margin - bounds.minX, margin - bounds.minY);
  drawStrokes(ctx, strokes, INK_WIDTH);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not save the signature"))), "image/png");
  });
}
