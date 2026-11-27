import { createElement as h } from 'react';
import type { CancellationReceipt } from '@prisma/client';
import { brandAsset } from '../../rate-cards/brand-assets';
import { dialablePhone } from '../../../common/utils/phone.util';
import { ensureFontRegistered } from '../../invoices/templates/tax-invoice-template';
import { amountInWords, type ReceiptBranding } from './receipt-template';

// Same construction as receipt-template.ts: createElement rather than JSX, and a dynamic ESM
// import of @react-pdf/renderer, for the reasons documented there.

export interface CancellationReceiptExtras {
  /** The tax invoice the cancellation fee was billed on, when one could be issued. */
  feeInvoiceNumber: string | null;
}

const SUCCESS = '#15803d';
const WARNING = '#b45309';
const INK = '#18181b';
const MUTED = '#6b6b72';
const LINE = '#e4e4e7';

function money(value: number, currency: string): string {
  const symbol = currency === 'INR' ? '₹' : `${currency} `;
  return `${symbol}${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

/**
 * The settlement in one line: money back, money still owed, or nothing either way. The headline
 * of the document, because it is the question the customer is asking.
 */
export function cancellationOutcome(receipt: {
  refundDue: number;
  balanceDue: number;
}): { label: string; amount: number; tone: 'refund' | 'due' | 'settled' } {
  if (receipt.refundDue > 0) {
    return {
      label: 'Refund due to you',
      amount: receipt.refundDue,
      tone: 'refund',
    };
  }
  if (receipt.balanceDue > 0) {
    return {
      label: 'Cancellation fee payable',
      amount: receipt.balanceDue,
      tone: 'due',
    };
  }
  return {
    label: 'Nothing further to pay or refund',
    amount: 0,
    tone: 'settled',
  };
}

export async function renderCancellationReceipt(
  receipt: CancellationReceipt,
  extras: CancellationReceiptExtras,
  logoBuffer: Buffer | undefined,
  branding: ReceiptBranding,
) {
  const { Document, Page, Text, View, Image, StyleSheet, Font } =
    await import('@react-pdf/renderer');
  ensureFontRegistered(Font);

  const brand = branding.primaryColor?.trim() || '#0b0b0c';
  const displayName = branding.companyName?.trim() || receipt.supplierName;
  const logoImage = logoBuffer ?? brandAsset('mark-black.png');
  const outcome = cancellationOutcome(receipt);
  const outcomeColour =
    outcome.tone === 'refund'
      ? SUCCESS
      : outcome.tone === 'due'
        ? WARNING
        : INK;

  const s = StyleSheet.create({
    page: {
      paddingTop: 38,
      paddingHorizontal: 40,
      paddingBottom: 46,
      fontSize: 9.5,
      color: INK,
      fontFamily: 'NotoSans',
    },
    topRule: { height: 3, backgroundColor: brand, marginBottom: 18 },
    masthead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 22,
    },
    identity: { flexDirection: 'row', alignItems: 'center' },
    logoFrame: {
      width: 42,
      height: 42,
      marginRight: 10,
      borderWidth: 1,
      borderColor: LINE,
      alignItems: 'center',
      justifyContent: 'center',
    },
    logo: { width: 34, height: 34, objectFit: 'contain' },
    companyName: { fontSize: 13, fontWeight: 'bold' },
    tagline: { fontSize: 8, color: MUTED, marginTop: 2 },
    title: { fontSize: 17, fontWeight: 'bold', textAlign: 'right' },
    titleNote: { fontSize: 8, color: MUTED, textAlign: 'right', marginTop: 3 },
    meta: { marginTop: 10, alignItems: 'flex-end' },
    metaRow: { flexDirection: 'row', marginBottom: 2 },
    label: { color: MUTED, marginRight: 6 },
    strong: { fontWeight: 'bold' },
    parties: {
      flexDirection: 'row',
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: LINE,
      paddingVertical: 12,
      marginBottom: 20,
    },
    col: { flex: 1, paddingRight: 14 },
    h: {
      fontSize: 8,
      color: MUTED,
      textTransform: 'uppercase',
      letterSpacing: 1,
      marginBottom: 4,
    },
    panel: { borderWidth: 1, borderColor: LINE, padding: 16, marginBottom: 18 },
    amount: { fontSize: 24, fontWeight: 'bold', color: outcomeColour },
    words: { fontSize: 9, color: '#3f3f46', marginTop: 6 },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      borderBottomWidth: 1,
      borderColor: '#f4f4f5',
      paddingVertical: 6,
    },
    rowLabel: { color: MUTED },
    detailRow: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderColor: '#f4f4f5',
      paddingVertical: 6,
    },
    detailLabel: { width: '34%', color: MUTED },
    detailValue: { flex: 1 },
    stamp: {
      marginTop: 22,
      alignSelf: 'flex-start',
      borderWidth: 2,
      borderColor: INK,
      color: INK,
      paddingVertical: 5,
      paddingHorizontal: 12,
      fontSize: 12,
      fontWeight: 'bold',
      letterSpacing: 1.5,
    },
    footer: {
      position: 'absolute',
      left: 40,
      right: 40,
      bottom: 24,
      borderTopWidth: 1,
      borderColor: LINE,
      paddingTop: 8,
      fontSize: 7.5,
      color: MUTED,
    },
  });

  const metaRow = (label: string, value: string) =>
    h(View, { key: label, style: s.metaRow }, [
      h(Text, { key: 'l', style: s.label }, label),
      h(Text, { key: 'v', style: s.strong }, value),
    ]);
  const sumRow = (label: string, value: string, bold = false) =>
    h(View, { key: label, style: s.row }, [
      h(Text, { key: 'l', style: bold ? s.strong : s.rowLabel }, label),
      h(Text, { key: 'v', style: bold ? s.strong : undefined }, value),
    ]);
  const detail = (label: string, value: string) =>
    h(View, { key: label, style: s.detailRow }, [
      h(Text, { key: 'l', style: s.detailLabel }, label),
      h(Text, { key: 'v', style: s.detailValue }, value),
    ]);

  const cur = receipt.currency;

  return h(
    Document,
    { title: receipt.receiptNumber },
    h(Page, { size: 'A4', style: s.page }, [
      h(View, { key: 'rule', style: s.topRule }),

      h(View, { key: 'masthead', style: s.masthead }, [
        h(View, { key: 'identity', style: s.identity }, [
          h(
            View,
            { key: 'logo-frame', style: s.logoFrame },
            h(Image, { src: logoImage, style: s.logo }),
          ),
          h(View, { key: 'copy' }, [
            h(Text, { key: 'c', style: s.companyName }, displayName),
            branding.tagline
              ? h(Text, { key: 't', style: s.tagline }, branding.tagline)
              : null,
          ]),
        ]),
        h(View, { key: 'title' }, [
          h(Text, { key: 't', style: s.title }, 'CANCELLATION RECEIPT'),
          h(
            Text,
            { key: 'n', style: s.titleNote },
            'Record of an order cancelled and how it is settled',
          ),
          h(View, { key: 'meta', style: s.meta }, [
            metaRow('Receipt No.', receipt.receiptNumber),
            metaRow('Cancelled on', formatDate(receipt.cancelledAt)),
            metaRow('Shipment', receipt.orderReference),
          ]),
        ]),
      ]),

      h(View, { key: 'parties', style: s.parties }, [
        h(View, { key: 'from', style: s.col }, [
          h(Text, { key: 'h', style: s.h }, 'Issued by'),
          h(Text, { key: 'n', style: s.strong }, receipt.supplierName),
          h(Text, { key: 'a' }, receipt.supplierAddress),
          receipt.supplierGstin
            ? h(Text, { key: 'g' }, `GSTIN: ${receipt.supplierGstin}`)
            : null,
        ]),
        h(View, { key: 'to', style: s.col }, [
          h(Text, { key: 'h', style: s.h }, 'Customer'),
          h(Text, { key: 'n', style: s.strong }, receipt.recipientName),
          dialablePhone(receipt.recipientPhone)
            ? h(Text, { key: 'p' }, receipt.recipientPhone)
            : null,
        ]),
      ]),

      h(View, { key: 'outcome', style: s.panel }, [
        h(Text, { key: 'h', style: s.h }, outcome.label),
        h(Text, { key: 'a', style: s.amount }, money(outcome.amount, cur)),
        outcome.amount > 0 && cur === 'INR'
          ? h(Text, { key: 'w', style: s.words }, amountInWords(outcome.amount))
          : null,
      ]),

      h(View, { key: 'sums', style: { marginBottom: 18 } }, [
        sumRow('Paid on this order', money(receipt.paidAmount, cur)),
        sumRow(
          'Less: cancellation fee',
          `-${money(receipt.cancellationFee, cur)}`,
        ),
        receipt.refundDue > 0
          ? sumRow('Refund due', money(receipt.refundDue, cur), true)
          : receipt.balanceDue > 0
            ? sumRow('Balance payable', money(receipt.balanceDue, cur), true)
            : sumRow('Balance', money(0, cur), true),
      ]),

      h(View, { key: 'details' }, [
        detail('Shipment', receipt.orderReference),
        receipt.destination ? detail('Destination', receipt.destination) : null,
        detail('Cancelled on', formatDate(receipt.cancelledAt)),
        receipt.cancellationReason
          ? detail('Reason', receipt.cancellationReason)
          : null,
        extras.feeInvoiceNumber
          ? detail('Fee billed on tax invoice', extras.feeInvoiceNumber)
          : null,
      ]),

      h(Text, { key: 'stamp', style: s.stamp }, 'ORDER CANCELLED'),

      h(View, { key: 'footer', style: s.footer }, [
        h(
          Text,
          { key: 'a' },
          // Said outright: the GST on the fee is on the tax invoice named above, not here.
          'This is a computer-generated receipt and does not require a signature. It is not a tax invoice.',
        ),
        branding.footerNotes
          ? h(Text, { key: 'n' }, branding.footerNotes)
          : null,
        h(
          Text,
          { key: 'c' },
          [branding.supportEmail, branding.supportPhone]
            .filter(Boolean)
            .join('  ·  '),
        ),
      ]),
    ]),
  );
}
