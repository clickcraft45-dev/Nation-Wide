import type {
  CustomsInvoiceBoxDto,
  ParcelPackageDto,
  ShipmentItemDto,
} from '@nationwide/shared-types';

/** "61*42*24" when all three sides are known, as the office writes it on the box. */
function dimensionsOf(pkg: ParcelPackageDto | undefined): string | null {
  if (!pkg?.lengthCm || !pkg.widthCm || !pkg.heightCm) return null;
  return `${pkg.lengthCm}*${pkg.widthCm}*${pkg.heightCm}`;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value)
    ? value.filter((v): v is T => !!v && typeof v === 'object')
    : [];
}

/**
 * An order's contents as the invoice prints them: one entry per box, with its weight, size and
 * the items packed in it. Built from what the booking recorded (the quote's items, each tagged
 * with its box) and the boxes as measured at the door, falling back to the boxes as booked.
 *
 * An item with no box recorded goes in box 1, which is what a one-box order means. Returns an
 * empty list when nothing was recorded, so older orders print no contents section at all.
 */
export function orderContentsBoxes(
  rawItems: unknown,
  rawPackages: unknown,
): CustomsInvoiceBoxDto[] {
  const items = asArray<ShipmentItemDto>(rawItems).filter(
    (item) => typeof item.description === 'string' && item.description.trim(),
  );
  const packages = asArray<ParcelPackageDto>(rawPackages);
  if (items.length === 0) return [];

  const boxOf = (item: ShipmentItemDto) =>
    item.box && item.box > 0 ? Math.floor(item.box) : 1;
  const boxCount = Math.max(packages.length, ...items.map(boxOf));

  return Array.from({ length: boxCount }, (_, i) => {
    const pkg = packages[i];
    return {
      weightKg: typeof pkg?.weightKg === 'number' ? pkg.weightKg : 0,
      dimensions: dimensionsOf(pkg),
      items: items
        .filter((item) => boxOf(item) === i + 1)
        .map((item) => ({
          description: item.description.trim(),
          quantity: Number(item.quantity) || 0,
          rate: Number(item.unitValue) || 0,
        })),
    };
  });
}

/**
 * The boxes an admin typed on a custom invoice, cleaned: empty item rows dropped, numbers
 * coerced, and boxes with neither a weight nor an item left out.
 */
export function cleanCustomBoxes(
  boxes: CustomsInvoiceBoxDto[] | undefined,
): CustomsInvoiceBoxDto[] {
  return (boxes ?? [])
    .map((box) => ({
      weightKg: Number(box.weightKg) || 0,
      dimensions: box.dimensions?.trim() || null,
      items: (box.items ?? [])
        .filter((item) => item.description?.trim())
        .map((item) => ({
          description: item.description.trim(),
          quantity: Number(item.quantity) || 0,
          rate: Number(item.rate) || 0,
        })),
    }))
    .filter((box) => box.items.length > 0 || box.weightKg > 0);
}

/** Who the shipment is going to, as printed on the invoice. */
export interface InvoiceConsignee {
  name: string | null;
  phone: string | null;
  /** Street lines, then "City, State PIN"; blanks left out. */
  addressLines: string[];
  country: string;
}

/**
 * The consignee from the order's quote, which holds the delivery address the customer gave and
 * the partner confirmed (or took down) at the door. Null when there is no quote to read.
 */
export function invoiceConsignee(
  quote:
    | {
        destName?: string | null;
        destPhone?: string | null;
        destAddressLine1?: string | null;
        destAddressLine2?: string | null;
        destCity?: string | null;
        destState?: string | null;
        destPostalCode?: string | null;
        destCountry?: string | null;
      }
    | null
    | undefined,
): InvoiceConsignee | null {
  if (!quote?.destCountry) return null;
  const clean = (v: string | null | undefined) => v?.trim() || null;
  const place = [clean(quote.destCity), clean(quote.destState)]
    .filter(Boolean)
    .join(', ');
  const placeLine = [place, clean(quote.destPostalCode)]
    .filter(Boolean)
    .join(' ');
  return {
    name: clean(quote.destName),
    phone: clean(quote.destPhone),
    addressLines: [
      clean(quote.destAddressLine1),
      clean(quote.destAddressLine2),
      placeLine || null,
    ].filter((line): line is string => Boolean(line)),
    country: quote.destCountry.trim(),
  };
}

/** How many boxes, how many items (pieces, by quantity) and what the boxes weigh together. */
export function contentsSummary(boxes: CustomsInvoiceBoxDto[]): {
  boxes: number;
  items: number;
  actualWeightKg: number;
} {
  return {
    boxes: boxes.length,
    items: boxes.reduce(
      (sum, box) =>
        sum + box.items.reduce((s, item) => s + (item.quantity || 0), 0),
      0,
    ),
    actualWeightKg:
      Math.round(
        boxes.reduce((sum, box) => sum + (box.weightKg || 0), 0) * 100,
      ) / 100,
  };
}
