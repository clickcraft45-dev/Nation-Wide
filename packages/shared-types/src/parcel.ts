import type { PickupRecipientDto } from "./pickup-request";

/**
 * One box. Dimensions are optional only so a document envelope can be booked on weight alone;
 * whenever they are given, all three are.
 */
export interface ParcelPackageDto {
  weightKg: number;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
}

/** One line of a shipment's contents — what DHL/FedEx/UPS/DPD ask for on the commercial invoice. */
export interface ShipmentItemDto {
  /** The kind of goods, e.g. "Garments". The description is the specific item, e.g. "Saree". */
  category?: string | null;
  description: string;
  quantity: number;
  /** Per unit, INR. */
  unitValue: number;
  hsCode?: string | null;
  /** Which box it is packed in, 1 for "Box 1". Null when not recorded (one box, or older data). */
  box?: number | null;
}

export interface SavedItemDto {
  id: string;
  category: string | null;
  description: string;
  hsCode: string | null;
  unitValue: number;
}

export interface SaveItemDto {
  category?: string;
  description: string;
  unitValue: number;
  hsCode?: string;
}

/** Where the customer's last pickup was collected from — prefills the next booking. */
export interface SavedPickupAddressDto {
  contactName: string;
  contactPhone: string;
  contactAltPhone?: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  latitude: number | null;
  longitude: number | null;
}

export interface SavedRecipientDto extends PickupRecipientDto {
  country: string;
  /**
   * What was last sent to this recipient. Picking their name brings these back, so a customer
   * shipping the same goods to the same person does not retype them. Read off the most recent
   * booking to that address — nothing extra is stored.
   */
  lastItems: ShipmentItemDto[] | null;
}

/** A consignee found by the admin search across every booking, with whose booking it was on. */
export interface ConsigneeSuggestionDto extends SavedRecipientDto {
  customerId: string;
  customerName: string;
}

/** Everything a booking form can prefill for one customer. */
export interface AddressBookDto {
  lastPickup: SavedPickupAddressDto | null;
  /** Every distinct place this customer has had a pickup from, newest first. */
  pickupAddresses: SavedPickupAddressDto[];
  recipients: SavedRecipientDto[];
  savedItems: SavedItemDto[];
}

/** The carriers' divisor: volumetric kg = L × W × H (cm) ÷ 5000. Matches the published terms. */
export const VOLUMETRIC_DIVISOR = 5000;

export function volumetricWeightKg(pkg: ParcelPackageDto): number {
  if (!pkg.lengthCm || !pkg.widthCm || !pkg.heightCm) return 0;
  return (pkg.lengthCm * pkg.widthCm * pkg.heightCm) / VOLUMETRIC_DIVISOR;
}

/**
 * A box's weight as it is charged: rounded UP to the next whole kilo (30.1 kg is charged as 31),
 * as the carriers bill each piece. Only a light envelope keeps the half-kilo step (0.3 kg is
 * charged as 0.5), so a document still prices on the 0.5 kg slab rather than jumping to 1 kg.
 * toFixed strips float noise first, so 31.000000001 stays 31.
 */
export function roundUpBoxWeightKg(kg: number): number {
  const w = Number(kg.toFixed(6));
  if (!(w > 0)) return 0;
  if (w <= 0.5) return 0.5;
  return Math.ceil(w);
}

/**
 * One box's chargeable weight: the greater of what it weighs and what it measures, rounded up to
 * the next whole kilo (see roundUpBoxWeightKg).
 */
export function boxChargeableWeightKg(pkg: ParcelPackageDto): number {
  return roundUpBoxWeightKg(Math.max(pkg.weightKg, volumetricWeightKg(pkg)));
}

/**
 * What the shipment is priced on: each box charged at the greater of its actual and volumetric
 * weight, rounded up to the next whole kilo, then summed. A 25 kg box that measures 30 kg counts
 * 30; boxes of 30.1 kg and 20.2 kg count 31 + 21 = 52. Shared by the browser (to preview) and the
 * server (to price), so the two cannot disagree.
 */
export function chargeableWeightKg(packages: ParcelPackageDto[]): number {
  const total = packages.reduce(
    (sum, pkg) => sum + boxChargeableWeightKg(pkg),
    0,
  );
  // toFixed first strips float noise (0.1 + 0.2) that would otherwise ceil to an extra cent.
  return Math.ceil(Number((total * 100).toFixed(6))) / 100;
}

/** One entry in the admin's list of recurring items. */
export interface ItemCatalogEntryDto {
  id: string;
  name: string;
  category: string | null;
  hsCode: string | null;
  defaultUnitValue: number | null;
}

export interface SaveItemCatalogEntryDto {
  name: string;
  category?: string;
  hsCode?: string;
  defaultUnitValue?: number;
}

/** An item typed on recent shipments that is not in the list yet, with how often. */
export interface UnlistedItemDto {
  name: string;
  category: string | null;
  hsCode: string | null;
  unitValue: number | null;
  timesUsed: number;
}
