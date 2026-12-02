import { NOTIFICATION_TEMPLATES as T } from './templates';

export interface NotificationCatalogEntry {
  template: string;
  /** Section on the admin page. */
  group: 'Quotes' | 'Pickups' | 'Payments and orders' | 'Tracking';
  label: string;
  /** When it goes out, in the admin's terms. */
  trigger: string;
}

/**
 * The automatic customer messages an admin can switch off, in the order the page lists them.
 *
 * Deliberately not every template:
 * - INVOICE_READY and RECEIPT_READY go out only when an admin issues or sends the document, so a
 *   switch would turn that button into one that silently does nothing.
 * - CUSTOM_TEXT is a message an admin typed by hand.
 * Anything an admin sends from the WhatsApp page ignores these switches for the same reason.
 */
export const NOTIFICATION_CATALOG: NotificationCatalogEntry[] = [
  {
    template: T.QUOTE_READY,
    group: 'Quotes',
    label: 'Quote ready',
    trigger: 'Staff price a quote the customer asked for.',
  },
  {
    template: T.QUOTE_REJECTED,
    group: 'Quotes',
    label: 'Quote declined',
    trigger: 'Staff decline a quote request.',
  },
  {
    template: T.PICKUP_REQUEST_NEEDED,
    group: 'Quotes',
    label: 'Schedule your pickup',
    trigger: 'The customer accepts a quote and still has to book a pickup.',
  },
  {
    template: T.PICKUP_REQUEST_RECEIVED,
    group: 'Pickups',
    label: 'Pickup request received',
    trigger: 'A pickup is booked, by the customer or by staff.',
  },
  {
    template: T.PICKUP_PARTNER_ASSIGNED,
    group: 'Pickups',
    label: 'Pickup partner assigned',
    trigger: 'Staff assign a pickup partner.',
  },
  {
    template: T.PICKUP_RESCHEDULED,
    group: 'Pickups',
    label: 'Pickup moved',
    trigger: 'Staff or the partner move the pickup date or slot.',
  },
  {
    template: T.PICKUP_PARTNER_ARRIVED,
    group: 'Pickups',
    label: 'Partner has arrived',
    trigger: 'The partner marks themselves at the door.',
  },
  {
    template: T.PICKUP_REJECTED,
    group: 'Pickups',
    label: 'Parcel not accepted',
    trigger: 'The partner refuses the parcel at the door.',
  },
  {
    template: T.PICKUP_CANCELLED,
    group: 'Pickups',
    label: 'Pickup cancelled',
    trigger: 'Staff cancel a pickup.',
  },
  {
    template: T.PICKUP_CONFIRMED,
    group: 'Pickups',
    label: 'Pickup or drop-off confirmed (legacy)',
    trigger: 'Staff update a pickup on the legacy pickups list.',
  },
  {
    template: T.PAYMENT_COLLECTED,
    group: 'Payments and orders',
    label: 'Payment received',
    trigger: 'The partner records payment taken at the door.',
  },
  {
    template: T.ORDER_CREATED_FROM_PICKUP,
    group: 'Payments and orders',
    label: 'Order created from pickup',
    trigger: 'The partner accepts the parcel and the order is created.',
  },
  {
    template: T.ORDER_CONFIRMATION,
    group: 'Payments and orders',
    label: 'Order confirmed',
    trigger: 'An order is placed directly, outside the pickup flow.',
  },
  {
    template: T.PICKED_UP,
    group: 'Tracking',
    label: 'Picked up',
    trigger: 'The shipment status becomes Picked up.',
  },
  {
    template: T.IN_TRANSIT,
    group: 'Tracking',
    label: 'In transit',
    trigger: 'The shipment status becomes In transit.',
  },
  {
    template: T.OUT_FOR_DELIVERY,
    group: 'Tracking',
    label: 'Out for delivery',
    trigger: 'The shipment status becomes Out for delivery.',
  },
  {
    template: T.DELIVERED,
    group: 'Tracking',
    label: 'Delivered',
    trigger: 'The shipment status becomes Delivered.',
  },
  {
    template: T.EXCEPTION,
    group: 'Tracking',
    label: 'Delay or exception',
    trigger: 'The carrier reports a delay or exception.',
  },
];

const BY_TEMPLATE = new Map(NOTIFICATION_CATALOG.map((e) => [e.template, e]));

export function isSwitchable(template: string): boolean {
  return BY_TEMPLATE.has(template);
}
