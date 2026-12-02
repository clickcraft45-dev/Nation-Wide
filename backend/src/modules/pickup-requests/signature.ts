import { BadRequestException, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import {
  TERMS_EFFECTIVE_DATE,
  type PickupSignatureSummaryDto,
} from '@nationwide/shared-types';

/**
 * A signature is a few strokes on a white canvas, exported as PNG by the app: tens of KB. The cap
 * leaves room for a large tablet screen and refuses anything that is plainly not a signature.
 */
export const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;

export const SignatureUpload = () =>
  UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_SIGNATURE_BYTES, files: 1 },
      fileFilter: (_req, file, callback) => {
        if (file.mimetype !== 'image/png') {
          callback(
            new BadRequestException('Send the signature as a PNG'),
            false,
          );
          return;
        }
        callback(null, true);
      },
    }),
  );

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The declared type is the client's word; the first eight bytes are the file's. */
export function isPng(buffer: Buffer): boolean {
  return (
    buffer.length > PNG_MAGIC.length && buffer.subarray(0, 8).equals(PNG_MAGIC)
  );
}

function rupees(amount: number): string {
  return `Rs ${amount.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * What the customer reads above the signing line, and what is kept with their signature.
 *
 * Built on the server, never taken from the app, so the record says what NationWide showed rather
 * than what a phone claims it showed. The amount is in it because the price is settled at the door
 * and is the thing most often disputed afterwards. Plain text: it is stored and shown verbatim.
 */
export function signatureTermsText(input: {
  amount: number;
  dropAtWarehouse: boolean;
  termsUrl: string;
  companyTerms: string | null;
}): string {
  const handedOver = input.dropAtWarehouse
    ? 'I have handed this parcel over at the NationWide warehouse.'
    : 'I have handed this parcel over to the NationWide pickup partner.';
  const lines = [
    'By signing below I confirm that:',
    `1. ${handedOver}`,
    '2. The contents, quantities and values I have declared are true and complete.',
    '3. The parcel holds no prohibited, restricted or dangerous items.',
    `4. I agree to pay ${rupees(input.amount)} for this shipment, including GST.`,
    `5. I accept the NationWide Terms & Conditions (effective ${TERMS_EFFECTIVE_DATE}), at ${input.termsUrl}.`,
  ];
  const extra = input.companyTerms?.trim();
  if (extra) lines.push('', 'Further terms:', extra);
  return lines.join('\n');
}

/**
 * Who signed, for the pickup record. `stale` when the price has moved since: the signature was
 * for a different amount and the customer is asked to sign again before the parcel is accepted.
 */
export function signatureSummary(
  pickup: {
    signatureKey: string | null;
    signedByName: string | null;
    signedAt: Date | null;
    signedAmount: number | null;
  },
  payable: number,
): PickupSignatureSummaryDto | null {
  if (!pickup.signatureKey || !pickup.signedAt) return null;
  return {
    signedByName: pickup.signedByName ?? '',
    signedAt: pickup.signedAt.toISOString(),
    amount: pickup.signedAmount,
    stale:
      pickup.signedAmount !== null &&
      Math.abs(pickup.signedAmount - payable) >= 0.01,
  };
}
