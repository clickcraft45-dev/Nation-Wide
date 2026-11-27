"use client";

import { useId } from "react";
import { PackagePlus, Plus, Trash2 } from "lucide-react";
import type { CustomsInvoiceBoxDto } from "@nationwide/shared-types";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { findCatalogItem, useItemCatalog } from "@/components/shipment/use-item-catalog";

/** The amounts as typed: strings, so a half-typed "21." is not coerced away. */
export type BoxItemForm = {
  description: string;
  quantity: string;
  rate: string;
};
export type BoxForm = {
  weightKg: string;
  dimensions: string;
  items: BoxItemForm[];
};

export const emptyBoxItem = (): BoxItemForm => ({
  description: "",
  quantity: "",
  rate: "",
});
export const emptyBox = (): BoxForm => ({
  weightKg: "",
  dimensions: "",
  items: [emptyBoxItem()],
});

export const boxNum = (v: string) => {
  const n = Number(v.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export const inr2 = (n: number) =>
  n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export function boxesWeight(boxes: BoxForm[]): number {
  return boxes.reduce((sum, b) => sum + boxNum(b.weightKg), 0);
}

export function boxesValue(boxes: BoxForm[]): number {
  return boxes.reduce((sum, b) => sum + b.items.reduce((s, i) => s + boxNum(i.quantity) * boxNum(i.rate), 0), 0);
}

/** The boxes as the API takes them, blank item rows left out. */
export function toBoxesPayload(boxes: BoxForm[]): CustomsInvoiceBoxDto[] {
  return boxes.map((box) => ({
    weightKg: boxNum(box.weightKg),
    dimensions: box.dimensions.trim() || null,
    items: box.items
      .filter((i) => i.description.trim())
      .map((i) => ({
        description: i.description.trim(),
        quantity: boxNum(i.quantity),
        rate: boxNum(i.rate),
      })),
  }));
}

/**
 * Each box with its weight and size, and the goods in it with quantity and rate. Shared by the
 * customs invoice and the GST custom invoice, so the office types boxes the same way on both.
 */
export function BoxesEditor({
  idPrefix,
  boxes,
  onChange,
  minBoxes = 1,
}: {
  idPrefix: string;
  boxes: BoxForm[];
  onChange: (boxes: BoxForm[]) => void;
  /** Boxes that cannot be removed: 1 on a customs invoice, 0 where the boxes are optional. */
  minBoxes?: number;
}) {
  const patchBox = (b: number, patch: Partial<BoxForm>) =>
    onChange(boxes.map((box, i) => (i === b ? { ...box, ...patch } : box)));
  const catalog = useItemCatalog();
  const listId = useId();
  /** Typing an item from the Items List fills its usual value, unless a rate is already typed. */
  const setDescription = (b: number, it: number, description: string) => {
    const listed = findCatalogItem(catalog, description);
    const rate = boxes[b]?.items[it]?.rate ?? "";
    patchItem(b, it, {
      description,
      ...(listed?.defaultUnitValue && !rate.trim() ? { rate: String(listed.defaultUnitValue) } : {}),
    });
  };
  const patchItem = (b: number, it: number, patch: Partial<BoxItemForm>) =>
    onChange(
      boxes.map((box, i) =>
        i === b
          ? {
              ...box,
              items: box.items.map((item, j) => (j === it ? { ...item, ...patch } : item)),
            }
          : box,
      ),
    );

  return (
    <div className="space-y-4">
      {/* The Items List, offered as each item is typed. Anything else is accepted as typed. */}
      <datalist id={listId}>
        {catalog.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>
      {boxes.map((box, b) => (
        <fieldset key={b} className="glass-field space-y-3 rounded-xl p-3">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-sm font-semibold text-foreground">Box {b + 1}</legend>
            {boxes.length > minBoxes && (
              <Button
                size="sm"
                variant="secondary"
                aria-label={`Remove box ${b + 1}`}
                onClick={() => onChange(boxes.filter((_, i) => i !== b))}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                Remove box
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-b${b}-wt`}>Weight, kg</Label>
              <Input
                id={`${idPrefix}-b${b}-wt`}
                inputMode="decimal"
                placeholder="21.8"
                value={box.weightKg}
                onChange={(e) => patchBox(b, { weightKg: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-b${b}-dim`}>Size, cm (L*W*H)</Label>
              <Input
                id={`${idPrefix}-b${b}-dim`}
                placeholder="61*42*24"
                value={box.dimensions}
                onChange={(e) => patchBox(b, { dimensions: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="hidden grid-cols-[1fr_5rem_6rem_6rem_2.75rem] gap-2 text-xs font-medium text-muted-foreground sm:grid">
              <span>Description of goods</span>
              <span>Quantity</span>
              <span>Rate, ₹</span>
              <span className="text-right">Value, ₹</span>
              <span />
            </div>
            {box.items.map((item, it) => (
              <div
                key={it}
                className="grid grid-cols-[1fr_1fr_1fr] gap-2 sm:grid-cols-[1fr_5rem_6rem_6rem_2.75rem] sm:items-center"
              >
                <Input
                  aria-label={`Box ${b + 1} item ${it + 1} description`}
                  className="col-span-3 sm:col-span-1"
                  placeholder="Steel masala box sets"
                  list={listId}
                  autoComplete="off"
                  value={item.description}
                  onChange={(e) => setDescription(b, it, e.target.value)}
                />
                <Input
                  aria-label={`Box ${b + 1} item ${it + 1} quantity`}
                  inputMode="decimal"
                  placeholder="Qty"
                  value={item.quantity}
                  onChange={(e) => patchItem(b, it, { quantity: e.target.value })}
                />
                <Input
                  aria-label={`Box ${b + 1} item ${it + 1} rate`}
                  inputMode="decimal"
                  placeholder="Rate"
                  value={item.rate}
                  onChange={(e) => patchItem(b, it, { rate: e.target.value })}
                />
                <span className="self-center text-right text-sm tabular-nums text-foreground">
                  {inr2(boxNum(item.quantity) * boxNum(item.rate))}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  className="col-span-3 sm:col-span-1 sm:h-11 sm:w-11 sm:p-0"
                  aria-label={`Remove box ${b + 1} item ${it + 1}`}
                  disabled={box.items.length === 1}
                  onClick={() => patchBox(b, { items: box.items.filter((_, j) => j !== it) })}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => patchBox(b, { items: [...box.items, emptyBoxItem()] })}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Add item
            </Button>
          </div>
        </fieldset>
      ))}
      <Button variant="secondary" onClick={() => onChange([...boxes, emptyBox()])}>
        <PackagePlus className="h-4 w-4" aria-hidden />
        Add box
      </Button>
    </div>
  );
}
