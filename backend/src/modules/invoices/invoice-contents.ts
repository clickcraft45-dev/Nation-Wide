import type {
  CustomInvoiceShipmentDto,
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
  email?: string | null;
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

/** Who sends the shipment, as printed on a builder invoice. */
export interface InvoiceConsignor {
  name: string;
  legalName?: string | null;
  addressLines: string[];
  phone: string | null;
  email?: string | null;
  /** "AADHAAR NO. 1234 5678 9012", or null when no ID was given. */
  idLine: string | null;
}

/** What a builder invoice's stored shipment details add to the PDF. */
export interface InvoiceShipmentExtras {
  consignor: InvoiceConsignor | null;
  consignee: InvoiceConsignee | null;
  shipments: { trackingNumber: string; providerName: string }[];
  destination: string | null;
  weightKg: number | null;
  /** Origin, carrier, service and terms, in that order; blanks left out. */
  details: { label: string; value: string }[];
}

const lines = (text: string | null | undefined) =>
  (text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/**
 * The consignor, consignee and shipment details typed on the GST invoice builder (stored as the
 * invoice's customShipment), in the shape the tax invoice template prints. Anything left blank is
 * left off rather than printed empty. Null in, nothing added.
 */
export function shipmentExtras(raw: unknown): InvoiceShipmentExtras {
  const d = (
    raw && typeof raw === 'object' ? raw : {}
  ) as CustomInvoiceShipmentDto;
  const clean = (v: string | null | undefined) => v?.trim() || null;

  const consignor = d.consignor?.name?.trim()
    ? {
        name: d.consignor.name.trim(),
        legalName: clean(d.consignor.legalName),
        addressLines: lines(d.consignor.address),
        phone: clean(d.consignor.phone),
        email: clean(d.consignor.email),
        idLine: clean(d.consignor.idNumber)
          ? [clean(d.consignor.idLabel), clean(d.consignor.idNumber)]
              .filter(Boolean)
              .join(' ')
          : null,
      }
    : null;

  const country = clean(d.consignee?.country);
  const consignee =
    d.consignee && country
      ? {
          name: clean(d.consignee.name),
          phone: clean(d.consignee.phone),
          email: clean(d.consignee.email),
          addressLines: lines(d.consignee.address),
          country,
        }
      : null;

  const awb = clean(d.awbNumber);
  const carrier = clean(d.carrier);
  const weight = Number(d.chargeableWeightKg);
  const details = (
    [
      ['Origin', clean(d.countryOfOrigin)],
      ['Carrier', carrier],
      ['Service', clean(d.service)],
      ['Terms', clean(d.terms)],
    ] as const
  )
    .filter(([, value]) => value)
    .map(([label, value]) => ({ label, value: value as string }));

  return {
    consignor,
    consignee,
    shipments: awb
      ? [{ trackingNumber: awb, providerName: carrier ?? '' }]
      : [],
    destination: country,
    weightKg: Number.isFinite(weight) && weight > 0 ? weight : null,
    details,
  };
}

/**
 * The shipment details as typed, trimmed, with blank fields and empty parties dropped. Null when
 * nothing at all was given, so an ordinary custom invoice stores nothing.
 */
export function cleanShipment(
  input: CustomInvoiceShipmentDto | null | undefined,
): CustomInvoiceShipmentDto | null {
  if (!input) return null;
  const t = (v: string | null | undefined) => v?.trim() || null;
  const consignor = t(input.consignor?.name)
    ? {
        name: t(input.consignor?.name)!,
        legalName: t(input.consignor?.legalName),
        address: t(input.consignor?.address),
        phone: t(input.consignor?.phone),
        email: t(input.consignor?.email),
        idLabel: t(input.consignor?.idLabel),
        idNumber: t(input.consignor?.idNumber),
      }
    : null;
  const consignee =
    t(input.consignee?.name) && t(input.consignee?.country)
      ? {
          name: t(input.consignee?.name)!,
          address: t(input.consignee?.address),
          country: t(input.consignee?.country)!,
          phone: t(input.consignee?.phone),
          email: t(input.consignee?.email),
        }
      : null;
  const weight = Number(input.chargeableWeightKg);
  const out: CustomInvoiceShipmentDto = {
    consignor,
    consignee,
    countryOfOrigin: t(input.countryOfOrigin),
    awbNumber: t(input.awbNumber),
    carrier: t(input.carrier),
    service: t(input.service),
    terms: t(input.terms),
    chargeableWeightKg: Number.isFinite(weight) && weight > 0 ? weight : null,
  };
  return Object.values(out).some((v) => v !== null) ? out : null;
}
