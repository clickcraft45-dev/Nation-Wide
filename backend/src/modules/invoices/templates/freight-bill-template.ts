import { createElement as h } from 'react';
import type { Invoice } from '@prisma/client';
import {
  customInvoiceLineTotal,
  type CustomInvoiceLineDto,
  type InvoiceScheduleColumnKey,
} from '@nationwide/shared-types';
import { brandAsset } from '../../rate-cards/brand-assets';
import {
  brandColor,
  ensureFontRegistered,
  formatDate,
  money,
  rupeesInWords,
  termLines,
  paymentLines,
  type InvoiceBranding,
  type InvoiceExtras,
} from './tax-invoice-template';

const INK = '#0b0b0c';
const MUTED = '#52525b';
const LINE = '#d4d4d8';

/** Plain figures, as a shipment list prints them: no currency sign on every cell. */
const figure = (n: number) =>
  n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const day = (value: string | null | undefined) =>
  value ? formatDate(new Date(value)) : '';

/**
 * The freight bill: a landscape tax invoice built around the shipment list, the way a courier
 * reseller bills a customer for a period. Bill-to on the left and the invoice particulars on the
 * right, one row per AWB, then bank details beside the totals, the amount in words, the terms and
 * a signature line.
 *
 * Same document data as the standard invoice (parties, tax split, lines); only the page differs.
 * Which table columns appear follows the office's tick boxes, and any charge columns they named
 * are added to the table.
 */
export async function renderFreightBill(
  invoice: Invoice,
  extras: InvoiceExtras,
  logoBuffer?: Buffer,
  branding: InvoiceBranding = {},
) {
  const { Document, Page, Text, View, Image, StyleSheet, Font } =
    await import('@react-pdf/renderer');
  ensureFontRegistered(Font);

  const brand = brandColor(branding.primaryColor);
  const displayName = branding.companyName?.trim() || invoice.supplierName;
  const logoImage = logoBuffer ?? brandAsset('mark-black.png');
  const lines = extras.customLines ?? [];

  const s = StyleSheet.create({
    page: {
      paddingTop: 28,
      paddingHorizontal: 30,
      paddingBottom: 40,
      fontSize: 8,
      lineHeight: 1.4,
      fontFamily: 'NotoSans',
      color: INK,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
    logo: { width: 56, height: 56, objectFit: 'contain' },
    company: { fontSize: 11, fontWeight: 700 },
    muted: { color: MUTED },
    titleRow: {
      marginTop: 10,
      borderTopWidth: 1.5,
      borderTopColor: brand,
      alignItems: 'center',
      paddingVertical: 5,
    },
    title: { fontSize: 12, fontWeight: 700, letterSpacing: 1.5 },
    meta: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 4,
    },
    billTo: { flex: 1.4 },
    label: { fontWeight: 700, marginBottom: 2 },
    metaBox: { width: 230 },
    metaRow: { flexDirection: 'row', paddingVertical: 1.5 },
    metaKey: { width: 95, color: MUTED },
    table: { marginTop: 12 },
    headRow: {
      flexDirection: 'row',
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: INK,
      paddingVertical: 4,
      fontWeight: 700,
    },
    row: {
      flexDirection: 'row',
      paddingVertical: 3.5,
      borderBottomWidth: 0.5,
      borderBottomColor: LINE,
    },
    right: { textAlign: 'right' },
    bottom: {
      flexDirection: 'row',
      marginTop: 10,
      borderTopWidth: 1,
      borderColor: INK,
    },
    bank: { flex: 1, paddingTop: 6 },
    totals: { width: 260, paddingTop: 6 },
    totalRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 2,
    },
    grand: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: INK,
      paddingVertical: 4,
      marginTop: 4,
      fontWeight: 700,
      fontSize: 9.5,
    },
    words: {
      flexDirection: 'row',
      marginTop: 6,
      paddingVertical: 4,
      borderTopWidth: 0.5,
      borderBottomWidth: 0.5,
      borderColor: LINE,
    },
    footer: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 8,
    },
    terms: { flex: 1, paddingRight: 20 },
    sign: {
      width: 220,
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      minHeight: 70,
    },
  });

  // The choosable columns, labelled as a freight bill words them. "Amount" at the end is the
  // row total; the "Freight" column is the base charge the office typed.
  const base: {
    key: InvoiceScheduleColumnKey;
    label: string;
    flex: number;
    right?: boolean;
    cell: (line: CustomInvoiceLineDto) => string;
  }[] = [
    { key: 'awb', label: 'AWB No.', flex: 1.7, cell: (l) => l.awbNumber ?? '' },
    { key: 'date', label: 'Date', flex: 1.2, cell: (l) => day(l.supplyDate) },
    {
      key: 'destination',
      label: 'Destination',
      flex: 1.7,
      cell: (l) => (l.destination ?? '').toUpperCase(),
    },
    {
      key: 'pieces',
      label: 'Pcs',
      flex: 0.6,
      right: true,
      cell: (l) => (l.pieces == null ? '' : String(l.pieces)),
    },
    { key: 'network', label: 'Network', flex: 1, cell: (l) => l.network ?? '' },
    { key: 'service', label: 'D/S', flex: 0.7, cell: (l) => l.service ?? '' },
    {
      key: 'weight',
      label: 'Weight',
      flex: 0.8,
      right: true,
      cell: (l) => (l.weightKg == null ? '' : String(l.weightKg)),
    },
    {
      key: 'amount',
      label: 'Freight',
      flex: 1.2,
      right: true,
      cell: (l) => figure(l.amount),
    },
    {
      key: 'customsDuty',
      label: 'Oth. Charges',
      flex: 1.1,
      right: true,
      cell: (l) => figure(l.otherCharges ?? 0),
    },
    {
      key: 'pss',
      label: 'PSS',
      flex: 0.8,
      right: true,
      cell: (l) => figure(l.pss ?? 0),
    },
    {
      key: 'fsc',
      label: 'Fuel Char',
      flex: 1.1,
      right: true,
      cell: (l) => figure(l.fsc ?? 0),
    },
  ];
  // In the order the office arranged them on the builder.
  const chosen = extras.scheduleColumns?.length
    ? extras.scheduleColumns
        .map((key) => base.find((c) => c.key === key))
        .filter((c): c is (typeof base)[number] => Boolean(c))
    : base;
  // The office's own charge columns sit after the standard ones, before the row total.
  const named = (extras.extraColumns ?? []).map((label, i) => ({
    key: `extra${i}`,
    label,
    flex: 1.2,
    right: true,
    cell: (l: CustomInvoiceLineDto) => figure(l.extras?.[i] ?? 0),
  }));
  // Named columns follow Freight, as on the original bill; with no Freight column they go last.
  const freightAt = chosen.findIndex((c) => c.key === 'amount');
  const columns: {
    key: string;
    label: string;
    flex: number;
    right?: boolean;
    cell: (line: CustomInvoiceLineDto) => string;
  }[] =
    freightAt >= 0
      ? [
          ...chosen.slice(0, freightAt + 1),
          ...named,
          ...chosen.slice(freightAt + 1),
        ]
      : [...chosen, ...named];

  const cellStyle = (c: { flex: number; right?: boolean }) => [
    { flex: c.flex, paddingHorizontal: 3 },
    ...(c.right ? [s.right] : []),
  ];

  const tax: [string, number][] =
    invoice.igstAmount > 0
      ? [[`IGST @ ${invoice.igstRate}%`, invoice.igstAmount]]
      : [
          [`CGST @ ${invoice.cgstRate}%`, invoice.cgstAmount],
          [`SGST @ ${invoice.sgstRate}%`, invoice.sgstAmount],
        ];

  const period = extras.billingPeriod;
  const metaRows: [string, string][] = [
    ['Invoice No :', invoice.invoiceNumber],
    ['Invoice Date :', formatDate(invoice.invoiceDate)],
    ...(period?.from
      ? [['Invoice From :', day(period.from)] as [string, string]]
      : []),
    ...(period?.to
      ? [['Invoice To :', day(period.to)] as [string, string]]
      : []),
    ...(extras.hsnCode
      ? [['HSN CODE:', extras.hsnCode] as [string, string]]
      : []),
    ['SAC CODE:', invoice.sacCode],
  ];

  const bank = extras.bank;
  const addressLines = (invoice.recipientAddress ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return h(
    Document,
    { title: invoice.invoiceNumber, author: displayName },
    h(Page, { size: 'A4', orientation: 'landscape', style: s.page }, [
      h(View, { key: 'header', style: s.header }, [
        logoImage
          ? h(Image, { key: 'logo', src: logoImage, style: s.logo })
          : null,
        h(View, { key: 'who', style: { flex: 1 } }, [
          h(
            Text,
            { key: 'n', style: [s.company, { marginBottom: 2 }] },
            displayName,
          ),
          ...(invoice.supplierAddress
            ? invoice.supplierAddress
                .split(/\r?\n/)
                .map((l, i) =>
                  h(Text, { key: `a${i}`, style: s.muted }, l.trim()),
                )
            : []),
          h(
            Text,
            { key: 'g', style: s.muted },
            `GSTIN ${invoice.supplierGstin}`,
          ),
        ]),
      ]),

      h(View, { key: 'titleRow', style: s.titleRow }, [
        h(Text, { key: 't', style: s.title }, 'TAX INVOICE'),
      ]),

      h(View, { key: 'meta', style: s.meta }, [
        h(View, { key: 'bill', style: s.billTo }, [
          h(Text, { key: 'l', style: s.label }, 'Bill To:'),
          h(Text, { key: 'n' }, invoice.recipientName),
          ...addressLines.map((line, i) =>
            h(Text, { key: `a${i}`, style: s.muted }, line),
          ),
          extras.recipientEmail
            ? h(Text, { key: 'em', style: s.muted }, extras.recipientEmail)
            : null,
          h(
            Text,
            { key: 'g', style: { marginTop: 4 } },
            `GST No: ${invoice.recipientGstin ?? 'Unregistered'}`,
          ),
        ]),
        h(
          View,
          { key: 'box', style: s.metaBox },
          metaRows.map(([key, value]) =>
            h(View, { key, style: s.metaRow }, [
              h(Text, { key: 'k', style: s.metaKey }, key),
              h(Text, { key: 'v' }, value),
            ]),
          ),
        ),
      ]),

      h(View, { key: 'table', style: s.table }, [
        h(View, { key: 'head', style: s.headRow, fixed: true }, [
          h(Text, { key: 'sn', style: { width: 28 } }, 'S.No.'),
          ...columns.map((c) =>
            h(Text, { key: c.key, style: cellStyle(c) }, c.label),
          ),
          h(Text, { key: 'total', style: [{ flex: 1.3 }, s.right] }, 'Amount'),
        ]),
        ...lines.map((line, i) =>
          h(View, { key: `row${i}`, style: s.row, wrap: false }, [
            h(Text, { key: 'sn', style: { width: 28 } }, String(i + 1)),
            ...columns.map((c) =>
              h(Text, { key: c.key, style: cellStyle(c) }, c.cell(line)),
            ),
            h(
              Text,
              { key: 'total', style: [{ flex: 1.3 }, s.right] },
              figure(customInvoiceLineTotal(line)),
            ),
          ]),
        ),
      ]),

      h(View, { key: 'bottom', style: s.bottom, wrap: false }, [
        h(View, { key: 'bank', style: s.bank }, [
          h(Text, { key: 'l', style: s.label }, 'Bank Details'),
          bank?.name ? h(Text, { key: 'n' }, `Bank Name : ${bank.name}`) : null,
          bank?.ifsc ? h(Text, { key: 'i' }, `IFSC Code : ${bank.ifsc}`) : null,
          bank?.accountNo
            ? h(Text, { key: 'a' }, `Account No. : ${bank.accountNo}`)
            : null,
          // The brand template's payment details, under any bank typed for this bill.
          ...(branding.paymentDetails?.trim()
            ? paymentLines(branding.paymentDetails).map((line, i) =>
                h(Text, { key: `p${i}` }, line),
              )
            : []),
        ]),
        h(View, { key: 'totals', style: s.totals }, [
          h(View, { key: 'sub', style: s.totalRow }, [
            h(Text, { key: 'l' }, 'Total Amount'),
            h(Text, { key: 'v' }, figure(invoice.taxableValue)),
          ]),
          ...tax.map(([label, amount], i) =>
            h(View, { key: `tax${i}`, style: s.totalRow }, [
              h(Text, { key: 'l' }, label),
              h(Text, { key: 'v' }, figure(amount)),
            ]),
          ),
          h(View, { key: 'grand', style: s.grand }, [
            h(Text, { key: 'l' }, 'GRAND TOTAL'),
            h(Text, { key: 'v' }, money(invoice.totalAmount)),
          ]),
        ]),
      ]),

      h(View, { key: 'words', style: s.words, wrap: false }, [
        h(
          Text,
          { key: 'l', style: [s.label, { width: 90 }] },
          'AMOUNT IN WORDS :',
        ),
        h(
          Text,
          { key: 'v', style: { flex: 1 } },
          rupeesInWords(invoice.totalAmount).toUpperCase(),
        ),
      ]),

      h(View, { key: 'footer', style: s.footer, wrap: false }, [
        h(View, { key: 'terms', style: s.terms }, [
          branding.termsAndConditions
            ? h(Text, { key: 'l', style: s.label }, 'Terms & Conditions :-')
            : null,
          ...(branding.termsAndConditions
            ? termLines(branding.termsAndConditions).map((term, i) =>
                h(Text, { key: `t${i}`, style: s.muted }, `${i + 1}. ${term}`),
              )
            : []),
        ]),
        h(View, { key: 'sign', style: s.sign }, [
          h(Text, { key: 'f', style: s.label }, `For ${displayName}`),
          h(Text, { key: 'a', style: s.label }, 'Authorized Signature'),
        ]),
      ]),
    ]),
  );
}
