import type {
  PublicTrackingResultDto,
  TrackingResultDto,
} from '@nationwide/shared-types';

/**
 * What the public tracking page may show. Tracking numbers are sequential (NW-26-00000123), so
 * anyone can walk the range: the answer must not hand out who sent a parcel, who receives it and
 * how to call them, or what the contents are worth. Enough stays for the real recipient to know
 * the parcel is theirs. The carrier behind the shipment (the reseller, its AWB, the forwarding
 * number) and the contents stay off it altogether: the customer deals with NationWide.
 *
 * Applied at the controller, after the cache, so answers cached before this existed are masked too.
 * Safe to apply twice.
 */
export function publicTracking(
  dto: TrackingResultDto | PublicTrackingResultDto,
): PublicTrackingResultDto {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { carrier, items, ...rest } = dto as TrackingResultDto;
  return {
    ...rest,
    customerName: maskName(dto.customerName) ?? '',
    consigneeName: maskName(dto.consigneeName),
    consigneePhone: maskPhone(dto.consigneePhone),
    redirectUrl: dto.redirectUrl ?? null,
    // Only for an "Others" carrier, where the visitor has to paste it into that carrier's page.
    redirectTrackingNumber: dto.redirectUrl
      ? (dto.redirectTrackingNumber ?? null)
      : null,
  };
}

/** "Ravi Kumar Sharma" → "Ravi S."; a single name stays as it is. */
export function maskName(name: string | null): string | null {
  if (!name) return name;
  const words = name.trim().split(/\s+/);
  if (words.length === 1) return words[0];
  const last = words[words.length - 1].replace(/\.$/, '');
  return `${words[0]} ${last.charAt(0).toUpperCase()}.`;
}

/** "+919876543210" → "•••• 3210". */
export function maskPhone(phone: string | null): string | null {
  if (!phone) return phone;
  const digits = phone.replace(/\D/g, '');
  return digits.length < 4 ? '••••' : `•••• ${digits.slice(-4)}`;
}
