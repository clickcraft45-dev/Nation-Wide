import { Injectable } from '@nestjs/common';
import { StorageService } from '../../database/storage.service';
import type { Invoice } from '@prisma/client';
import {
  renderTaxInvoice,
  type InvoiceBranding,
  type InvoiceExtras,
} from './templates/tax-invoice-template';
import { renderFreightBill } from './templates/freight-bill-template';
import {
  renderCustomsInvoice,
  type CustomsSignature,
} from './templates/customs-invoice-template';
import { renderInvoiceStatement } from './templates/invoice-statement-template';
import type {
  CustomsInvoiceDto,
  InvoiceStatementDto,
} from '@nationwide/shared-types';

@Injectable()
export class InvoicePdfService {
  constructor(private readonly storage: StorageService) {}

  /**
   * Renders one tax invoice to a PDF buffer.
   *
   * Mirrors RateCardPdfService, including the dynamic import: @react-pdf/renderer is ESM-only, so
   * a static top-level import would break Jest's CJS runtime for every spec that merely pulls in
   * app.module.ts. See classic-template.ts for the full explanation.
   */
  async render(
    invoice: Invoice,
    extras: InvoiceExtras,
    branding: InvoiceBranding,
  ): Promise<Buffer> {
    // A missing/unreadable logo must never fail a document render — the template already
    // handles an absent logo, and an invoice is a statutory record that has to issue.
    const logoBuffer = branding.logoPath
      ? await this.storage.get(branding.logoPath).catch(() => undefined)
      : undefined;

    const { renderToBuffer } = await import('@react-pdf/renderer');
    // The freight bill is the same invoice on a different page (see freight-bill-template.ts).
    const render =
      extras.layout === 'FREIGHT_BILL' ? renderFreightBill : renderTaxInvoice;
    const document = await render(invoice, extras, logoBuffer, branding);
    return renderToBuffer(document as Parameters<typeof renderToBuffer>[0]);
  }

  /** A customer's statement of invoices for a period. Rendered on demand, never stored. */
  async renderStatement(
    statement: InvoiceStatementDto,
    supplier: { name: string; gstin: string | null; address: string | null },
    branding: InvoiceBranding,
  ): Promise<Buffer> {
    const logoBuffer = branding.logoPath
      ? await this.storage.get(branding.logoPath).catch(() => undefined)
      : undefined;
    const { renderToBuffer } = await import('@react-pdf/renderer');
    const document = await renderInvoiceStatement(
      statement,
      supplier,
      logoBuffer,
      branding,
    );
    return renderToBuffer(document as Parameters<typeof renderToBuffer>[0]);
  }

  /** A customs invoice for a personal shipment. Rendered on demand, never stored or numbered. */
  async renderCustoms(
    input: CustomsInvoiceDto,
    signature: CustomsSignature | null = null,
  ): Promise<Buffer> {
    const { renderToBuffer } = await import('@react-pdf/renderer');
    const document = await renderCustomsInvoice(input, signature);
    return renderToBuffer(document as Parameters<typeof renderToBuffer>[0]);
  }
}
