import type { TrackingStatusCode } from "./tracking";

export interface RawTrackingEventDto {
  id: string;
  rawStatus: string;
  canonicalStatus: TrackingStatusCode;
  canonicalStatusLabel: string;
  eventTime: string; // ISO 8601
  location: string | null;
}

export interface ExternalTrackingNumberDto {
  id: string;
  providerId: string;
  externalTrackingNumber: string;
}

/**
 * What happened to the order's GST invoice when an AWB was mapped: sent to the customer on
 * WhatsApp with the AWB printed on it, not billable yet (order unpaid, nothing issued), or failed.
 */
export interface AwbInvoiceDeliveryDto {
  status: "SENT" | "NOT_BILLABLE" | "FAILED";
  invoiceNumber: string | null;
  /** Why it failed, e.g. company GSTIN missing in Settings. */
  reason: string | null;
}

export interface ShipmentAdminDetailDto {
  id: string;
  internalTrackingNumber: string;
  orderId: string;
  providerId: string;
  providerCode: string;
  currentStatus: TrackingStatusCode | null;
  lastSyncedAt: string | null; // ISO 8601
  externalTrackingNumbers: ExternalTrackingNumberDto[];
  events: RawTrackingEventDto[];
  /** Set only on the response to mapping an AWB. */
  invoiceDelivery?: AwbInvoiceDeliveryDto;
}

export interface IntegrationHealthDto {
  providerCode: string;
  windowSize: number;
  totalCalls: number;
  successCount: number;
  errorCount: number;
  errorRatePercent: number;
  avgLatencyMs: number | null;
  lastCallAt: string | null; // ISO 8601
  lastError: { message: string; occurredAt: string } | null;
}

export interface AuditLogEntryDto {
  id: string;
  actorEmail: string;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  // Resolved live for WeightSlab entries only (see AdminService.listAuditLogs) — null for every
  // other entity type.
  rateProviderName: string | null;
  zoneName: string | null;
  createdAt: string; // ISO 8601
}

export interface DashboardSummaryDto {
  /** Total registered customers. A count, so the dashboard KPI never fetches the table to size it. */
  totalCustomers: number;
  newQuotes: number;
  needsManualReview: number;
  scheduledPickups: number;
  dropOffs: number;
  pendingPayments: number;
}

// ---------------------------------------------------------------------------
// Staff / admin account management
// ---------------------------------------------------------------------------

/**
 * An ADMIN or SUPER_ADMIN account. PICKUP_PARTNER rows live in the same table but are managed through
 * their own endpoints (see PickupPartnerDto) — the two have different lifecycles and different
 * people administer them.
 *
 * There is deliberately no password field: the hash never leaves the backend.
 */
/** Every internal role. CUSTOMER is excluded — customers are not AdminUser rows. */
export type ManagedAdminRole = 'ADMIN' | 'SUPER_ADMIN' | 'PICKUP_PARTNER';

export interface AdminUserDto {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  alternatePhone: string | null;
  role: ManagedAdminRole;
  isActive: boolean;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601
}

export interface CreateAdminUserDto {
  email: string;
  password: string;
  // Creation stays ADMIN/SUPER_ADMIN: partner accounts come from the application-approval flow, which
  // records who approved whom. An existing account can still be moved to PICKUP_PARTNER by edit.
  role: 'ADMIN' | 'SUPER_ADMIN';
  name?: string;
  phone?: string;
  alternatePhone?: string | null;
}

/** Every field optional — the dashboard PATCHes only what changed. */
export interface UpdateAdminUserDto {
  name?: string;
  phone?: string;
  alternatePhone?: string | null;
  role?: ManagedAdminRole;
  /** Deactivating also revokes the account's refresh token, ending its sessions. */
  isActive?: boolean;
}

export interface ResetAdminUserPasswordDto {
  password: string;
}

/** What a customer force delete erases, counted before anything is touched. */
export interface CustomerErasurePreviewDto {
  id: string;
  name: string;
  /** What the admin must type to confirm. */
  confirmWith: string;
  erased: {
    orders: number;
    quotes: number;
    pickups: number;
    shipments: number;
    /** Payment and cancellation receipts. */
    receipts: number;
    onlinePayments: number;
    reviews: number;
    photos: number;
  };
  /** GST invoices, which are kept: unlinked from the account, still on the GST Invoices page. */
  invoicesKept: number;
}

/** What a staff user or pickup partner force delete does, counted first. */
export interface StaffErasurePreviewDto {
  id: string;
  name: string;
  role: string;
  confirmWith: string;
  /** Audit entries by or about them, which are erased. */
  auditEntries: number;
  /** Pickups they were still on, which go back to the assignment queue. */
  activePickupsReturned: number;
  /** Rate cards, rate card PDFs, expenses and B2B links re-attributed to the admin deleting them. */
  recordsReattributed: number;
}

export interface ForceDeleteRequestDto {
  /** The account's name (or email), typed to confirm. */
  confirm: string;
}
