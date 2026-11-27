import { createElement as h } from 'react';
import type { InvoiceStatementDto } from '@nationwide/shared-types';
import { brandAsset } from '../../rate-cards/brand-assets';
import {
  ensureFontRegistered,
  rupeesInWords,
  type InvoiceBranding,
} from './tax-invoice-template';

// createElement and a dynamic ESM import, as in tax-invoice-template.ts.

const INK = '#0b0b0c';
const MUTED = '#6b6b72';
const PAPER = '#f6f6f7';
const LINE = '#e4e4e7';

function money(value: number): string {
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

/**
 * A statement of every GST invoice one customer was issued over a period, with the period's
 * totals. It lists invoices; it is not itself a tax invoice, and says so in its title and footer.
 */
export async function renderInvoiceStatement(
  statement: InvoiceStatementDto,
  supplier: { name: string; gstin: string | null; address: string | null },
  logoBuffer: Buffer | undefined,
  branding: InvoiceBranding,
) {
  const { Document, Page, Text, View, Image, StyleSheet, Font } =
    await import('@react-pdf/renderer');
  ensureFontRegistered(Font);

  const brand = branding.primaryColor?.trim() || '#7f1020';
  const displayName = branding.companyName?.trim() || supplier.name;
  const logoImage = logoBuffer ?? brandAsset('mark-black.png');
  const hasIgst = statement.totals.igstAmount > 0;
  const hasCgst = statement.totals.cgstAmount > 0 || !hasIgst;

  const s = StyleSheet.create({
    page: {
      paddingTop: 36,
      paddingHorizontal: 36,
      paddingBottom: 60,
      fontSize: 8,
      lineHeight: 1.4,
      fontFamily: 'NotoSans',
      color: INK,
    },
    accent: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 4,
      backgroundColor: brand,
    },
    masthead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    identity: { flexDirection: 'row', alignItems: 'center', flex: 1 },
    logo: { width: 40, height: 40, objectFit: 'contain', marginRight: 10 },
    companyName: { fontSize: 13, fontWeight: 'bold', lineHeight: 1.25 },
    muted: { color: MUTED },
    title: {
      fontSize: 16,
      fontWeight: 'bold',
      textAlign: 'right',
      lineHeight: 1.25,
    },
    subtitle: { fontSize: 8, color: MUTED, textAlign: 'right', marginTop: 3 },
    strip: {
      flexDirection: 'row',
      marginTop: 16,
      padding: 10,
      backgroundColor: PAPER,
      borderRadius: 6,
    },
    cell: { flex: 1, paddingRight: 8 },
    label: {
      fontSize: 6.5,
      color: MUTED,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginBottom: 2,
    },
    value: { fontSize: 9, fontWeight: 'bold' },
    table: { marginTop: 18 },
    headRow: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: INK,
    },
    row: {
      flexDirection: 'row',
      borderBottomWidth: 0.5,
      borderBottomColor: LINE,
    },
    th: {
      fontSize: 6.5,
      fontWeight: 'bold',
      color: MUTED,
      textTransform: 'uppercase',
      paddingVertical: 5,
      paddingHorizontal: 3,
    },
    td: { paddingVertical: 5, paddingHorizontal: 3 },
    right: { textAlign: 'right' },
    strong: { fontWeight: 'bold' },
    totalRow: {
      flexDirection: 'row',
      borderTopWidth: 1.5,
      borderTopColor: INK,
    },
    words: { marginTop: 14 },
    footer: {
      position: 'absolute',
      top: 800,
      left: 36,
      right: 36,
      borderTopWidth: 0.5,
      borderTopColor: LINE,
      paddingTop: 7,
      flexDirection: 'row',
      justifyContent: 'space-between',
      fontSize: 7,
      color: MUTED,
    },
  });

  // Declared once so the header, rows and totals cannot drift apart.
  const w = {
    n: { width: '4%' },
    no: { width: '15%' },
    date: { width: '11%' },
    desc: { flex: 1 },
    taxable: { width: '12%' },
    cgst: { width: '9%' },
    sgst: { width: '9%' },
    igst: { width: '10%' },
    total: { width: '12%' },
  } as const;

  const taxCells = (
    key: string,
    cg: number,
    sg: number,
    ig: number,
    bold = false,
  ) => [
    hasCgst
      ? h(
          Text,
          {
            key: `${key}-c`,
            style: [s.td, s.right, w.cgst, bold ? s.strong : {}],
          },
          money(cg),
        )
      : null,
    hasCgst
      ? h(
          Text,
          {
            key: `${key}-s`,
            style: [s.td, s.right, w.sgst, bold ? s.strong : {}],
          },
          money(sg),
        )
      : null,
    hasIgst
      ? h(
          Text,
          {
            key: `${key}-i`,
            style: [s.td, s.right, w.igst, bold ? s.strong : {}],
          },
          money(ig),
        )
      : null,
  ];

  const { totals } = statement;

  return h(
    Document,
    {
      title: `Statement ${statement.customer.name} ${statement.period.label}`,
      author: displayName,
    },
    h(Page, { size: 'A4', style: s.page }, [
      h(View, { key: 'accent', style: s.accent, fixed: true }),
      h(View, { key: 'masthead', style: s.masthead }, [
        h(View, { key: 'id', style: s.identity }, [
          h(Image, { key: 'logo', src: logoImage, style: s.logo }),
          h(View, { key: 'copy', style: { flex: 1 } }, [
            h(Text, { key: 'n', style: s.companyName }, displayName),
            supplier.address
              ? h(Text, { key: 'a', style: s.muted }, supplier.address)
              : null,
            supplier.gstin
              ? h(Text, { key: 'g', style: s.muted }, `GSTIN ${supplier.gstin}`)
              : null,
          ]),
        ]),
        h(View, { key: 'title' }, [
          h(Text, { key: 't', style: s.title }, 'STATEMENT OF INVOICES'),
          h(
            Text,
            { key: 'st', style: s.subtitle },
            `${statement.period.kind} statement · ${statement.period.label}`,
          ),
        ]),
      ]),

      h(View, { key: 'strip', style: s.strip }, [
        h(View, { key: 'to', style: [s.cell, { flex: 2 }] }, [
          h(Text, { key: 'l', style: s.label }, 'Customer'),
          h(Text, { key: 'v', style: s.value }, statement.customer.name),
          statement.customer.address
            ? h(Text, { key: 'a', style: s.muted }, statement.customer.address)
            : null,
          h(
            Text,
            { key: 'g', style: s.muted },
            `GSTIN ${statement.customer.gstin ?? 'Unregistered (B2C)'}`,
          ),
        ]),
        h(View, { key: 'period', style: [s.cell, { flex: 1.6 }] }, [
          h(Text, { key: 'l', style: s.label }, 'Period'),
          h(
            Text,
            { key: 'v', style: s.value },
            `${formatDate(`${statement.from}T00:00:00+05:30`)} to ${formatDate(`${statement.to}T00:00:00+05:30`)}`,
          ),
        ]),
        h(View, { key: 'count', style: s.cell }, [
          h(Text, { key: 'l', style: s.label }, 'Invoices'),
          h(
            Text,
            { key: 'v', style: s.value },
            String(statement.invoices.length),
          ),
        ]),
        h(View, { key: 'sum', style: s.cell }, [
          h(Text, { key: 'l', style: s.label }, 'Total billed'),
          h(Text, { key: 'v', style: s.value }, money(totals.totalAmount)),
        ]),
      ]),

      h(View, { key: 'table', style: s.table }, [
        h(View, { key: 'head', style: s.headRow, fixed: true }, [
          h(Text, { key: 'n', style: [s.th, w.n] }, '#'),
          h(Text, { key: 'no', style: [s.th, w.no] }, 'Invoice no.'),
          h(Text, { key: 'd', style: [s.th, w.date] }, 'Date'),
          h(Text, { key: 'x', style: [s.th, w.desc] }, 'Description'),
          h(Text, { key: 't', style: [s.th, s.right, w.taxable] }, 'Taxable'),
          hasCgst
            ? h(Text, { key: 'c', style: [s.th, s.right, w.cgst] }, 'CGST')
            : null,
          hasCgst
            ? h(Text, { key: 's', style: [s.th, s.right, w.sgst] }, 'SGST')
            : null,
          hasIgst
            ? h(Text, { key: 'i', style: [s.th, s.right, w.igst] }, 'IGST')
            : null,
          h(Text, { key: 'tt', style: [s.th, s.right, w.total] }, 'Total'),
        ]),
        ...statement.invoices.map((inv, i) =>
          h(View, { key: inv.id, style: s.row, wrap: false }, [
            h(Text, { key: 'n', style: [s.td, w.n, s.muted] }, String(i + 1)),
            h(Text, { key: 'no', style: [s.td, w.no] }, inv.invoiceNumber),
            h(
              Text,
              { key: 'd', style: [s.td, w.date] },
              formatDate(inv.invoiceDate),
            ),
            h(Text, { key: 'x', style: [s.td, w.desc] }, inv.description),
            h(
              Text,
              { key: 't', style: [s.td, s.right, w.taxable] },
              money(inv.taxableValue),
            ),
            ...taxCells(inv.id, inv.cgstAmount, inv.sgstAmount, inv.igstAmount),
            h(
              Text,
              { key: 'tt', style: [s.td, s.right, w.total, s.strong] },
              money(inv.totalAmount),
            ),
          ]),
        ),
        h(View, { key: 'totals', style: s.totalRow, wrap: false }, [
          h(Text, { key: 'n', style: [s.td, w.n] }, ''),
          h(
            Text,
            { key: 'l', style: [s.td, s.strong, { flex: 1 }] },
            'Total for the period',
          ),
          h(
            Text,
            { key: 't', style: [s.td, s.right, w.taxable, s.strong] },
            money(totals.taxableValue),
          ),
          ...taxCells(
            'total',
            totals.cgstAmount,
            totals.sgstAmount,
            totals.igstAmount,
            true,
          ),
          h(
            Text,
            { key: 'tt', style: [s.td, s.right, w.total, s.strong] },
            money(totals.totalAmount),
          ),
        ]),
      ]),

      totals.nonTaxableCharges > 0 || totals.discountAmount > 0
        ? h(
            Text,
            { key: 'other', style: [s.muted, { marginTop: 6 }] },
            [
              totals.nonTaxableCharges > 0
                ? `Includes ${money(totals.nonTaxableCharges)} of charges outside GST.`
                : null,
              totals.discountAmount > 0
                ? `Discounts of ${money(totals.discountAmount)} already taken off the totals.`
                : null,
            ]
              .filter(Boolean)
              .join(' '),
          )
        : null,

      h(View, { key: 'words', style: s.words, wrap: false }, [
        h(Text, { key: 'l', style: s.label }, 'Total in words'),
        h(
          Text,
          { key: 'v', style: s.strong },
          rupeesInWords(totals.totalAmount),
        ),
      ]),

      statement.cancelledCount > 0
        ? h(
            Text,
            { key: 'cx', style: [s.muted, { marginTop: 10 }] },
            `${statement.cancelledCount} cancelled ${statement.cancelledCount === 1 ? 'invoice is' : 'invoices are'} not included.`,
          )
        : null,

      h(View, { key: 'foot', style: s.footer, fixed: true }, [
        h(
          Text,
          { key: 'a' },
          'A statement of invoices already issued. Not a tax invoice: each invoice listed is the tax document.',
        ),
        h(Text, {
          key: 'p',
          render: ({
            pageNumber,
            totalPages,
          }: {
            pageNumber: number;
            totalPages: number;
          }) => `Page ${pageNumber} of ${totalPages}`,
        }),
      ]),
    ]),
  );
}
