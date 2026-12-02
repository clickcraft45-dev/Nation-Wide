/**
 * One automatic customer message and whether it goes out, per channel. Served by
 * GET /admin/notification-settings; a message nobody has switched is on for both channels.
 */
export interface NotificationSettingDto {
  /** The template key, e.g. "pickup_partner_assigned". Also the id in the PATCH path. */
  template: string;
  group: string;
  label: string;
  /** When it goes out, in the admin's terms. */
  trigger: string;
  /** The text the customer reads, with each variable shown as {name}. */
  preview: string;
  whatsappEnabled: boolean;
  pushEnabled: boolean;
  /** WhatsApp sends logged in the last 30 days, by outcome. */
  last30Days: { total: number; failed: number };
  /** Who last changed a switch, and when; null while it has never been changed. */
  updatedAt: string | null; // ISO 8601
  updatedByName: string | null;
}

export interface UpdateNotificationSettingDto {
  whatsappEnabled?: boolean;
  pushEnabled?: boolean;
}
