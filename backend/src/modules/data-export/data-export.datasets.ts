import type { DataExportGroup } from '@nationwide/shared-types';
import type { Cell } from '../../common/xlsx/xlsx-writer';

/**
 * Every table of business records the Data export page offers, in the order the sheets appear.
 * Columns are not listed here: each sheet carries every column of its table, read from the Prisma
 * schema, so a field added later is exported without touching this file. Pricing tables (rate
 * cards, zones, slabs) are left out: they have their own Excel export under Pricing.
 */
export interface DatasetDef {
  key: string;
  /** Prisma model name. */
  model: string;
  label: string;
  group: DataExportGroup;
  description: string;
  /** Whether the date range picks rows by createdAt; false exports the whole list. */
  dated: boolean;
  /** Relations to load for `extra`. */
  include?: Record<string, unknown>;
  /** Readable columns added after the table's own, from what `include` loaded. */
  extra?: (row: Record<string, unknown>) => Record<string, Cell>;
}

type Shipmentish = {
  internalTrackingNumber: string;
  provider?: { name: string } | null;
  externalTrackingNumbers?: { externalTrackingNumber: string }[];
};

const list = (values: (string | null | undefined)[]) =>
  [...new Set(values.filter((v): v is string => !!v))].join(', ');

export const DATASETS: DatasetDef[] = [
  {
    key: 'orders',
    model: 'Order',
    label: 'Orders',
    group: 'Orders and shipping',
    description:
      'Every order with payment, refund, cancellation and due details, its NW number, carrier, AWB and consignee.',
    dated: true,
    include: {
      shipments: {
        select: {
          internalTrackingNumber: true,
          provider: { select: { name: true } },
          externalTrackingNumbers: { select: { externalTrackingNumber: true } },
        },
      },
      quote: {
        select: {
          destName: true,
          destPhone: true,
          destAddressLine1: true,
          destAddressLine2: true,
          destCity: true,
          destState: true,
          destPostalCode: true,
          destCountry: true,
          weightKg: true,
          shipmentType: true,
        },
      },
    },
    extra: (row) => {
      const shipments = (row.shipments ?? []) as Shipmentish[];
      const q = (row.quote ?? null) as Record<
        string,
        string | number | null
      > | null;
      return {
        'NW number': list(shipments.map((s) => s.internalTrackingNumber)),
        Carrier: list(shipments.map((s) => s.provider?.name)),
        'Carrier AWB': list(
          shipments.flatMap((s) =>
            (s.externalTrackingNumbers ?? []).map(
              (e) => e.externalTrackingNumber,
            ),
          ),
        ),
        Consignee: q?.destName ?? null,
        'Consignee phone': q?.destPhone ?? null,
        'Consignee address': q
          ? [
              q.destAddressLine1,
              q.destAddressLine2,
              q.destCity,
              q.destState,
              q.destPostalCode,
            ]
              .filter(Boolean)
              .join(', ')
          : null,
        'Destination country': q?.destCountry ?? null,
        'Shipment type': q?.shipmentType ?? null,
        'Weight (kg)': q?.weightKg ?? null,
      };
    },
  },
  {
    key: 'shipments',
    model: 'Shipment',
    label: 'Shipments',
    group: 'Orders and shipping',
    description:
      'NW numbers, carrier and current tracking status of every shipment.',
    dated: true,
    include: {
      externalTrackingNumbers: { select: { externalTrackingNumber: true } },
    },
    extra: (row) => ({
      'Carrier AWB': list(
        (
          (row.externalTrackingNumbers ?? []) as {
            externalTrackingNumber: string;
          }[]
        ).map((e) => e.externalTrackingNumber),
      ),
    }),
  },
  {
    key: 'awb-numbers',
    model: 'ExternalTrackingNumber',
    label: 'Carrier AWB numbers',
    group: 'Orders and shipping',
    description:
      'Each carrier AWB mapped to a shipment, with what the carrier sent back.',
    dated: true,
  },
  {
    key: 'awb-bookings',
    model: 'AwbBooking',
    label: 'AWB bookings',
    group: 'Orders and shipping',
    description:
      'Every AWB booked with a provider: status, AWB and forwarding number, what was sent and returned (passwords removed).',
    dated: true,
  },
  {
    key: 'tracking-events',
    model: 'TrackingEvent',
    label: 'Tracking events',
    group: 'Orders and shipping',
    description: 'Every tracking scan received for a shipment.',
    dated: true,
  },
  {
    key: 'quotes',
    model: 'Quote',
    label: 'Quotes',
    group: 'Orders and shipping',
    description:
      'Quote requests with shipper, consignee, boxes, items and the price given.',
    dated: true,
  },
  {
    key: 'quote-options',
    model: 'RateQuoteOption',
    label: 'Quote price options',
    group: 'Orders and shipping',
    description: 'Each carrier price shown on a quote, with the breakdown.',
    dated: true,
  },
  {
    key: 'pickup-requests',
    model: 'PickupRequest',
    label: 'Pickup requests',
    group: 'Orders and shipping',
    description:
      'Door pickups and warehouse drop-offs: contact, address, partner, verified boxes, checklist, payment, discounts and surcharges.',
    dated: true,
  },
  {
    key: 'pickups',
    model: 'Pickup',
    label: 'Pickups (legacy)',
    group: 'Orders and shipping',
    description: 'The older pickup records.',
    dated: true,
  },
  {
    key: 'pickup-photos',
    model: 'PickupPhoto',
    label: 'Pickup photos',
    group: 'Orders and shipping',
    description:
      'Parcel and ID photos taken at pickup (links, not the images).',
    dated: true,
  },
  {
    key: 'customers',
    model: 'Customer',
    label: 'Customers',
    group: 'People',
    description:
      'Every customer and B2B account: contact, address, GSTIN and KYC.',
    dated: false,
  },
  {
    key: 'staff',
    model: 'AdminUser',
    label: 'Staff and partners',
    group: 'People',
    description:
      'Admins, staff and pickup partners with their role and last location.',
    dated: false,
  },
  {
    key: 'saved-items',
    model: 'SavedItem',
    label: 'Customer saved items',
    group: 'People',
    description: 'Items customers saved for their shipments.',
    dated: false,
  },
  {
    key: 'reviews',
    model: 'Review',
    label: 'Reviews',
    group: 'People',
    description: 'Customer ratings and comments.',
    dated: true,
  },
  {
    key: 'b2b-links',
    model: 'B2bLink',
    label: 'B2B links',
    group: 'People',
    description:
      'Links issued to B2B customers (the link secret is not exported).',
    dated: false,
  },
  {
    key: 'invoices',
    model: 'Invoice',
    label: 'GST invoices',
    group: 'Money',
    description:
      'Every tax invoice with supplier, buyer, consignee, taxes, totals, custom lines and boxes.',
    dated: true,
  },
  {
    key: 'invoice-lines',
    model: 'InvoiceLine',
    label: 'GST invoice lines',
    group: 'Money',
    description: 'The lines of each GST invoice.',
    dated: true,
  },
  {
    key: 'receipts',
    model: 'Receipt',
    label: 'Payment receipts',
    group: 'Money',
    description: 'Every payment receipt, with method and split.',
    dated: true,
  },
  {
    key: 'cancellation-receipts',
    model: 'CancellationReceipt',
    label: 'Cancellation receipts',
    group: 'Money',
    description: 'Paid, kept and refunded on each cancelled order.',
    dated: true,
  },
  {
    key: 'online-payments',
    model: 'OnlinePayment',
    label: 'Online payments',
    group: 'Money',
    description: 'Online payment attempts and their review.',
    dated: true,
  },
  {
    key: 'expenses',
    model: 'Expense',
    label: 'Expenses',
    group: 'Money',
    description: 'Every recorded expense.',
    dated: true,
  },
  {
    key: 'expense-categories',
    model: 'ExpenseCategory',
    label: 'Expense categories',
    group: 'Money',
    description: 'The expense categories.',
    dated: false,
  },
  {
    key: 'coupons',
    model: 'Coupon',
    label: 'Coupons',
    group: 'Money',
    description: 'Coupon codes with their discount and use.',
    dated: false,
  },
  {
    key: 'item-catalog',
    model: 'ItemCatalogEntry',
    label: 'Items list',
    group: 'Records',
    description: 'The items list used for suggestions.',
    dated: false,
  },
  {
    key: 'announcements',
    model: 'Announcement',
    label: 'Events and offers',
    group: 'Records',
    description: 'Announcements and offers published.',
    dated: false,
  },
  {
    key: 'notifications',
    model: 'Notification',
    label: 'Notifications',
    group: 'Records',
    description: 'Messages sent to customers.',
    dated: true,
  },
  {
    key: 'audit-logs',
    model: 'AuditLog',
    label: 'Audit log',
    group: 'Records',
    description: 'Who changed what and when.',
    dated: true,
  },
];

/** Columns never exported, in any table: credentials and the secrets behind links. */
export const SECRET_FIELDS = new Set([
  'passwordHash',
  'hashedRefreshToken',
  'tokenHash',
]);
