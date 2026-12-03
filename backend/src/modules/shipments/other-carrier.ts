import type { Prisma } from '@prisma/client';
import { isHttpUrl, type OtherCarrierDto } from '@nationwide/shared-types';

/**
 * The carrier staff typed in for an AWB mapped to "Others", kept on that mapping's raw_metadata.
 * Null for any other mapping, or one whose link is not a usable http(s) URL.
 */
export function otherCarrierFrom(
  raw: Prisma.JsonValue | null | undefined,
): OtherCarrierDto | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { otherCarrierName, otherCarrierTrackingUrl } = raw as Record<
    string,
    unknown
  >;
  if (
    typeof otherCarrierTrackingUrl !== 'string' ||
    !isHttpUrl(otherCarrierTrackingUrl)
  ) {
    return null;
  }
  return {
    name:
      typeof otherCarrierName === 'string' && otherCarrierName.trim()
        ? otherCarrierName.trim()
        : null,
    trackingUrl: otherCarrierTrackingUrl.trim(),
  };
}
