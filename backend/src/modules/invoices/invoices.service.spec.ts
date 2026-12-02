import { BadRequestException } from '@nestjs/common';
import { InvoicesService } from './invoices.service';
import { Prisma } from '@prisma/client';

const COMPLETE_SETTINGS = {
  gstin: '36AABCU9603R1ZM',
  legalName: 'NationWide Logistics Pvt Ltd',
  address: 'Plot 4, Hitech City, Hyderabad',
  stateName: 'Telangana',
  stateCode: '36',
  sacCode: '996812',
  supportEmail: 'billing@nationwidelogistics.co',
  supportPhone: '+914012345678',
  logoPath: null,
};

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    customerId: 'cust-1',
    status: 'COMPLETED',
    paidAmount: 808,
    customer: {
      id: 'cust-1',
      name: 'Ravi Kumar',
      phone: '+919876500000',
      gstin: null,
      address: 'Banjara Hills, Hyderabad',
    },
    quote: {
      destCity: 'Dubai',
      destCountry: 'United Arab Emirates',
      originState: 'Telangana',
      weightKg: 2,
      quotedAmount: null,
      selectedOption: {
        taxableSubtotal: 600,
        gstAmount: 108,
        nationwideCut: 100,
        finalPrice: 808,
      },
    },
    pickupRequest: null,
    shipments: [
      {
        internalTrackingNumber: 'NW-26-000123',
        providerId: 'prov-icl',
        provider: { name: 'ICL' },
        externalTrackingNumbers: [] as {
          providerId: string;
          externalTrackingNumber: string;
        }[],
      },
    ],
    ...overrides,
  };
}

describe('InvoicesService', () => {
  let prisma: {
    invoice: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    order: { findUnique: jest.Mock; findMany: jest.Mock };
    invoiceLine: { findUnique: jest.Mock };
    customer: { findUnique: jest.Mock };
    auditLog: { create: jest.Mock };
    $queryRawUnsafe: jest.Mock;
  };
  let companySettings: { get: jest.Mock };
  let invoicePdf: { render: jest.Mock };
  let notifications: { enqueue: jest.Mock };
  let storage: { put: jest.Mock; get: jest.Mock };
  let config: { getOrThrow: jest.Mock };
  let service: InvoicesService;

  beforeEach(() => {
    prisma = {
      invoice: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        create: jest
          .fn()
          .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({ id: 'inv-1', ...data }),
          ),
        update: jest
          .fn()
          .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({ id: 'inv-1', ...COMPLETE_SETTINGS, ...data }),
          ),
      },
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrder()),
        findMany: jest.fn().mockResolvedValue([]),
      },
      invoiceLine: { findUnique: jest.fn().mockResolvedValue(null) },
      customer: {
        findUnique: jest.fn().mockResolvedValue(makeOrder().customer),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      // The invoice-number counter.
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ value: 42 }]),
    };
    companySettings = { get: jest.fn().mockResolvedValue(COMPLETE_SETTINGS) };
    invoicePdf = { render: jest.fn().mockResolvedValue(Buffer.from('pdf')) };
    notifications = { enqueue: jest.fn().mockResolvedValue('notif-1') };
    // S3 is the only real side effect these tests don't want; the PDF renderer is already mocked.
    storage = {
      put: jest.fn().mockResolvedValue({ key: 'k', size: 3 }),
      get: jest.fn().mockResolvedValue(Buffer.from('pdf')),
    };
    config = {
      getOrThrow: jest.fn((key: string) =>
        key === 'PUBLIC_BASE_URL'
          ? 'https://api.nationwidelogistics.co'
          : 'a-signing-secret-at-least-16-chars',
      ),
    };

    service = new InvoicesService(
      prisma as never,
      config as never,
      companySettings as never,
      invoicePdf as never,
      notifications as never,
      storage as never,
    );
  });

  describe('list search', () => {
    it('finds an invoice by number, billed-to details, description or tracking number', async () => {
      await service.list({ q: '  NW/2026-27/0042  ' });
      const { where } = prisma.invoice.findMany.mock.calls[0][0] as {
        where: { OR: Record<string, unknown>[] };
      };
      const has = { contains: 'NW/2026-27/0042', mode: 'insensitive' };
      expect(where.OR).toEqual([
        { invoiceNumber: has },
        { recipientName: has },
        { recipientPhone: has },
        { recipientGstin: has },
        { customLineDescription: has },
        { order: { shipments: { some: { internalTrackingNumber: has } } } },
      ]);
      // The count uses the same filter, so the pages add up to what was found.
      expect(prisma.invoice.count).toHaveBeenCalledWith({ where });
    });

    it('lists everything when the search is blank', async () => {
      await service.list({ q: '   ' });
      const { where } = prisma.invoice.findMany.mock.calls[0][0] as {
        where: Record<string, unknown>;
      };
      expect(where.OR).toBeUndefined();
    });
  });

  describe('readPdf', () => {
    const issued = {
      id: 'inv-1',
      invoiceNumber: 'NW/2026-27/00042',
      invoiceDate: new Date('2026-09-25T00:00:00.000Z'),
      orderId: null,
      customLines: null,
      pdfPath: 'invoices/2026/09/NW-2026-27-00042.pdf',
    };

    it('serves the stored document without re-rendering it', async () => {
      // Sent: the customer has it, so it is a filed tax record and never changes.
      prisma.invoice.findUnique.mockResolvedValue({
        ...issued,
        kind: 'CUSTOM',
        status: 'ISSUED',
        sentAt: new Date('2026-09-26T00:00:00.000Z'),
      });

      const { filename } = await service.readPdf('inv-1');

      expect(storage.get).toHaveBeenCalledWith(issued.pdfPath);
      // The stored PDF is the tax record. Reprinting it from today's settings would rewrite it.
      expect(invoicePdf.render).not.toHaveBeenCalled();
      expect(filename).toBe('NW-2026-27-00042.pdf');
    });

    describe('an invoice not sent yet follows the current template', () => {
      const unsent = {
        ...issued,
        kind: 'CUSTOM',
        status: 'ISSUED',
        sentAt: null,
        supplierName: 'Old Legal Name',
        supplierGstin: COMPLETE_SETTINGS.gstin,
        supplierAddress: COMPLETE_SETTINGS.address,
        supplierEmail: COMPLETE_SETTINGS.supportEmail,
        supplierPhone: COMPLETE_SETTINGS.supportPhone,
      };

      it('takes the new supplier details and redraws the PDF', async () => {
        prisma.invoice.findUnique.mockResolvedValue(unsent);
        prisma.invoice.update.mockResolvedValue({
          ...unsent,
          supplierName: COMPLETE_SETTINGS.legalName,
        });

        await service.readPdf('inv-1');

        expect(prisma.invoice.update).toHaveBeenCalledWith({
          where: { id: 'inv-1' },
          data: expect.objectContaining({
            supplierName: COMPLETE_SETTINGS.legalName,
          }) as object,
        });
        expect(invoicePdf.render).toHaveBeenCalled();
      });

      it('leaves a cancelled invoice alone', async () => {
        prisma.invoice.findUnique.mockResolvedValue({
          ...unsent,
          status: 'CANCELLED',
        });
        await service.readPdf('inv-1');
        expect(invoicePdf.render).not.toHaveBeenCalled();
      });

      it('serves the stored copy if the template is incomplete', async () => {
        prisma.invoice.findUnique.mockResolvedValue(unsent);
        companySettings.get.mockResolvedValue({
          ...COMPLETE_SETTINGS,
          gstin: null,
        });
        const { filename } = await service.readPdf('inv-1');
        expect(invoicePdf.render).not.toHaveBeenCalled();
        expect(filename).toBe('NW-2026-27-00042.pdf');
      });
    });

    // The hole this closed: the invoice row is created first and the PDF uploaded after, so an
    // S3 outage at that moment burned a number from the statutory series and left a bill that
    // could never be downloaded by anyone.
    it('renders and stores one when the upload failed at issue time', async () => {
      prisma.invoice.findUnique.mockResolvedValue({ ...issued, pdfPath: null });

      const { buffer } = await service.readPdf('inv-1');

      expect(invoicePdf.render).toHaveBeenCalled();
      expect(storage.put).toHaveBeenCalled();
      expect(buffer).toEqual(Buffer.from('pdf'));
    });

    it('remembers where it put it, so the next read is a plain fetch', async () => {
      prisma.invoice.findUnique.mockResolvedValue({ ...issued, pdfPath: null });

      await service.readPdf('inv-1');

      expect(prisma.invoice.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'inv-1' },
          data: { pdfPath: 'invoices/2026/09/NW-2026-27-00042.pdf' },
        }),
      );
    });

    it('rebuilds a custom invoice from its own frozen schedule', async () => {
      prisma.invoice.findUnique.mockResolvedValue({
        ...issued,
        pdfPath: null,
        customLines: [
          { awbNumber: '6003402616', amount: 1103.76, fsc: 396.65 },
        ],
      });

      await service.readPdf('inv-1');

      expect(invoicePdf.render).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          customLines: [
            { awbNumber: '6003402616', amount: 1103.76, fsc: 396.65 },
          ],
        }),
        expect.anything(),
      );
    });
  });

  describe('issuing', () => {
    it('refuses to issue when the company GST identity is incomplete', async () => {
      companySettings.get.mockResolvedValue({
        ...COMPLETE_SETTINGS,
        gstin: null,
        stateCode: null,
      });

      await expect(
        service.generateForOrder('order-1', 'admin-1'),
      ).rejects.toThrow(BadRequestException);
      // Critically, no number was consumed and nothing was written.
      expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
      expect(prisma.invoice.create).not.toHaveBeenCalled();
    });

    // Post-tax by decision: the taxable value and the GST on it describe what the supply was
    // worth, and the coupon comes off the payable total underneath — so the tax figures stay
    // reconcilable against the rate card.
    it('takes a coupon off AFTER tax, leaving the taxable value and GST untouched', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrder({ discountAmount: 100, coupon: { code: 'SAVE100' } }),
      );

      await service.generateForOrder('order-1', 'admin-1');

      const data = prisma.invoice.create.mock.calls[0][0].data as Record<
        string,
        number | string
      >;
      const undiscounted =
        Number(data.taxableValue) +
        Number(data.totalTax) +
        Number(data.nonTaxableCharges);
      expect(data.discountAmount).toBe(100);
      expect(data.discountCode).toBe('SAVE100');
      expect(data.totalAmount).toBe(undiscounted - 100);
    });

    it('never lets a coupon push an invoice below zero', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrder({ discountAmount: 999_999, coupon: { code: 'HUGE' } }),
      );

      await service.generateForOrder('order-1', 'admin-1');

      const data = prisma.invoice.create.mock.calls[0][0].data as Record<
        string,
        number
      >;
      expect(data.totalAmount).toBe(0);
    });

    it('snapshots supplier and recipient rather than leaving them to be joined later', async () => {
      await service.generateForOrder('order-1', 'admin-1');

      const data = prisma.invoice.create.mock.calls[0][0].data as Record<
        string,
        unknown
      >;
      expect(data).toMatchObject({
        supplierGstin: '36AABCU9603R1ZM',
        supplierStateCode: '36',
        recipientName: 'Ravi Kumar',
        recipientGstin: null,
        sacCode: '996812',
      });
    });

    it('numbers the invoice per financial year', async () => {
      await service.generateForOrder('order-1', 'admin-1');

      const counterName = prisma.$queryRawUnsafe.mock.calls[0][1] as string;
      expect(counterName).toMatch(/^invoice:\d{4}-\d{2}$/);

      const data = prisma.invoice.create.mock.calls[0][0].data as {
        invoiceNumber: string;
        sequenceNumber: number;
      };
      expect(data.sequenceNumber).toBe(42);
      expect(data.invoiceNumber).toMatch(/^NW\/\d{4}-\d{2}\/00042$/);
    });

    it('treats a Telangana pickup by a Telangana supplier as intra-state (CGST+SGST)', async () => {
      await service.generateForOrder('order-1', 'admin-1');

      const data = prisma.invoice.create.mock.calls[0][0].data as Record<
        string,
        number
      >;
      expect(data.cgstAmount).toBe(54);
      expect(data.sgstAmount).toBe(54);
      expect(data.igstAmount).toBe(0);
    });

    it('treats an out-of-state pickup as inter-state (IGST)', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrder({
          pickupRequest: {
            pickupState: 'Karnataka',
            verifiedTaxableSubtotal: null,
            verifiedGstAmount: null,
            verifiedNationwideCut: null,
            verifiedPrice: null,
            verifiedWeightKg: null,
            estimatedWeightKg: 2,
          },
        }),
      );

      await service.generateForOrder('order-1', 'admin-1');

      const data = prisma.invoice.create.mock.calls[0][0].data as Record<
        string,
        number | string
      >;
      expect(data.placeOfSupplyCode).toBe('29');
      expect(data.igstAmount).toBe(108);
      expect(data.cgstAmount).toBe(0);
    });

    it('keeps the NationWide Cut out of the taxable value', async () => {
      await service.generateForOrder('order-1', 'admin-1');

      const data = prisma.invoice.create.mock.calls[0][0].data as Record<
        string,
        number
      >;
      expect(data.taxableValue).toBe(600);
      expect(data.nonTaxableCharges).toBe(100);
      expect(data.totalAmount).toBe(808);
    });

    it('is idempotent — an order that already has an invoice returns it untouched', async () => {
      prisma.invoice.findUnique.mockResolvedValue({
        id: 'inv-existing',
        invoiceNumber: 'NW/2026-27/00001',
      });

      const result = await service.generateForOrder('order-1', 'admin-1');

      expect(result).toMatchObject({ id: 'inv-existing' });
      expect(prisma.invoice.create).not.toHaveBeenCalled();
      expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
    });

    it('never invoices a cancelled order', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrder({ status: 'CANCELLED' }),
      );
      await expect(
        service.generateForOrder('order-1', 'admin-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('issueConsolidated', () => {
    const FROM = new Date('2026-09-01');
    const TO = new Date('2026-09-30');

    it('bills every unbilled paid order in the window on ONE invoice, taxed once on the total', async () => {
      prisma.order.findMany.mockResolvedValue([
        makeOrder({ id: 'order-a' }),
        makeOrder({ id: 'order-b' }),
      ]);

      const { invoice, skipped } = await service.issueConsolidated(
        'cust-1',
        FROM,
        TO,
        'admin-1',
      );

      expect(skipped).toEqual([]);
      // One number consumed for the whole period, not one per order.
      expect(prisma.$queryRawUnsafe).toHaveBeenCalledTimes(1);
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.kind).toBe('CONSOLIDATED');
      // No orderId: the orders are the lines, which keeps Invoice.orderId's @unique meaningful.
      expect(data.orderId).toBeUndefined();
      expect(data.lines.create).toHaveLength(2);
      // Each order is 600 taxable + 108 GST + 100 outside tax; the sums land on the invoice.
      expect(data.taxableValue).toBe(1200);
      expect(data.totalTax).toBe(216);
      expect(data.nonTaxableCharges).toBe(200);
      expect(data.totalAmount).toBe(1616);
      expect(invoice.pdfPath).toBeDefined();
    });

    it('skips orders already billed on their own invoice or an earlier consolidated one', async () => {
      prisma.order.findMany.mockResolvedValue([
        makeOrder({ id: 'order-own-invoice' }),
        makeOrder({ id: 'order-on-a-line' }),
        makeOrder({ id: 'order-fresh' }),
      ]);
      prisma.invoice.findUnique.mockImplementation(
        ({ where }: { where: { orderId?: string } }) =>
          Promise.resolve(
            where.orderId === 'order-own-invoice' ? { id: 'inv-old' } : null,
          ),
      );
      prisma.invoiceLine.findUnique.mockImplementation(
        ({ where }: { where: { orderId: string } }) =>
          Promise.resolve(
            where.orderId === 'order-on-a-line' ? { id: 'line-old' } : null,
          ),
      );

      const { skipped } = await service.issueConsolidated(
        'cust-1',
        FROM,
        TO,
        'admin-1',
      );

      expect(skipped.map((s) => s.orderId)).toEqual([
        'order-own-invoice',
        'order-on-a-line',
      ]);
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(
        data.lines.create.map((l: { orderId: string }) => l.orderId),
      ).toEqual(['order-fresh']);
    });

    it('only considers PAID orders — an unpaid supply can still change price', async () => {
      prisma.order.findMany.mockResolvedValue([makeOrder()]);

      await service.issueConsolidated('cust-1', FROM, TO, 'admin-1');

      expect(prisma.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            paymentStatus: 'PAID',
            status: { not: 'CANCELLED' },
          }),
        }),
      );
    });

    it('refuses a window whose orders ship from two states, which cannot share a tax treatment', async () => {
      prisma.order.findMany.mockResolvedValue([
        makeOrder({ id: 'order-ts' }),
        makeOrder({
          id: 'order-ka',
          quote: { ...makeOrder().quote, originState: 'Karnataka' },
        }),
      ]);

      await expect(
        service.issueConsolidated('cust-1', FROM, TO, 'admin-1'),
      ).rejects.toThrow(/more than one state/);
      // Refused before a number was consumed.
      expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
    });

    it('refuses when nothing in the window is billable, rather than issuing an empty invoice', async () => {
      prisma.order.findMany.mockResolvedValue([]);
      await expect(
        service.issueConsolidated('cust-1', FROM, TO, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.invoice.create).not.toHaveBeenCalled();
    });

    it('rejects an inverted date range rather than silently returning nothing', async () => {
      await expect(
        service.issueConsolidated('cust-1', TO, FROM, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('public link signing', () => {
    it('accepts the signature it generates and rejects anything else', () => {
      const token = service.signatureFor('inv-1');
      expect(service.verifySignature('inv-1', token)).toBe(true);
      expect(service.verifySignature('inv-2', token)).toBe(false);
      // A wrong-length token must return false, not throw — timingSafeEqual throws on a length
      // mismatch, which would turn a malformed URL into a 500.
      expect(service.verifySignature('inv-1', 'short')).toBe(false);
      expect(service.verifySignature('inv-1', '')).toBe(false);
    });
  });

  describe('cancelling', () => {
    it('cancels in place, keeping the number consumed', async () => {
      prisma.invoice.findUnique.mockResolvedValue({
        id: 'inv-1',
        status: 'ISSUED',
        invoiceNumber: 'NW/2026-27/00042',
      });

      await service.cancel('inv-1', 'Duplicate of 00041', 'admin-1');

      const data = prisma.invoice.update.mock.calls[0][0].data as Record<
        string,
        unknown
      >;
      expect(data.status).toBe('CANCELLED');
      expect(data).not.toHaveProperty('invoiceNumber');
      expect(prisma.auditLog.create).toHaveBeenCalled();
    });
  });

  describe('review before sending', () => {
    const unsent = {
      id: 'inv-1',
      kind: 'ORDER',
      status: 'ISSUED',
      orderId: 'order-1',
      invoiceNumber: 'NW/2026-27/00042',
      invoiceDate: new Date('2026-09-25T00:00:00.000Z'),
      sentAt: null,
      supplierStateCode: '36',
      recipientName: 'Ravi Kumar',
      recipientPhone: '+919876500000',
      recipientGstin: null,
      recipientAddress: null,
      placeOfSupplyState: 'Telangana',
      placeOfSupplyCode: '36',
      taxableValue: 600,
      totalTax: 108,
      nonTaxableCharges: 100,
      discountAmount: 0,
      totalAmount: 808,
    };

    it('recalculates tax at the same rate and redraws the PDF', async () => {
      prisma.invoice.findUnique.mockResolvedValue(unsent);
      // Prisma returns the whole row, not just what changed.
      prisma.invoice.update.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) =>
          Promise.resolve({ ...unsent, ...data }),
      );
      await service.updateBeforeSend(
        'inv-1',
        { taxableValue: 1000, placeOfSupplyState: 'Karnataka' },
        'admin-1',
      );
      const data = prisma.invoice.update.mock.calls[0][0].data as Record<
        string,
        number
      >;
      expect(data.taxableValue).toBe(1000);
      // Out of state now: IGST at the 18% the invoice was issued at.
      expect(data.igstAmount).toBe(180);
      expect(data.cgstAmount).toBe(0);
      expect(data.totalAmount).toBe(1280);
      expect(invoicePdf.render).toHaveBeenCalled();
      expect(prisma.auditLog.create).toHaveBeenCalled();
    });

    it('refuses to edit an invoice the customer already has', async () => {
      prisma.invoice.findUnique.mockResolvedValue({
        ...unsent,
        sentAt: new Date(),
      });
      await expect(
        service.updateBeforeSend('inv-1', { taxableValue: 1 }, 'admin-1'),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.invoice.update).not.toHaveBeenCalled();
    });

    it('prints the mapped carrier AWB in place of our own reference', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrder({
          shipments: [
            {
              internalTrackingNumber: 'NW-26-000123',
              providerId: 'prov-dhl',
              provider: { name: 'DHL' },
              externalTrackingNumbers: [
                { providerId: 'prov-icl', externalTrackingNumber: 'OLD1' },
                {
                  providerId: 'prov-dhl',
                  externalTrackingNumber: '1234567890',
                },
              ],
            },
          ],
        }),
      );
      await service.generateForOrder('order-1', 'admin-1');
      const extras = invoicePdf.render.mock.calls[0][1] as {
        shipments: { trackingNumber: string }[];
      };
      expect(extras.shipments[0].trackingNumber).toBe('1234567890');
      // Issuing never sends: staff send it after reviewing.
      expect(notifications.enqueue).not.toHaveBeenCalled();
    });
  });

  describe('statement', () => {
    const row = (overrides: Record<string, unknown>) => ({
      id: 'inv-x',
      invoiceNumber: 'NW/2026-27/00100',
      financialYear: '2026-27',
      kind: 'ORDER',
      status: 'ISSUED',
      orderId: 'order-1',
      customerId: 'cust-1',
      customLineDescription: null,
      invoiceDate: new Date('2026-11-05T06:00:00Z'),
      periodFrom: null,
      periodTo: null,
      recipientName: 'Ravi Kumar',
      recipientPhone: '+919876500000',
      recipientGstin: null,
      recipientAddress: null,
      placeOfSupplyState: 'Telangana',
      placeOfSupplyCode: '36',
      currency: 'INR',
      taxableValue: 1000,
      cgstRate: 9,
      cgstAmount: 90,
      sgstRate: 9,
      sgstAmount: 90,
      igstRate: 0,
      igstAmount: 0,
      totalTax: 180,
      nonTaxableCharges: 0,
      discountAmount: 0,
      totalAmount: 1180,
      breakdownSource: 'RATE_OPTION',
      sentAt: null,
      cancelledAt: null,
      cancellationReason: null,
      customer: { name: 'Ravi Kumar', phone: '+919876500000' },
      _count: { lines: 0 },
      order: {
        shipments: [{ internalTrackingNumber: 'NW-26-000123' }],
        quote: { destCity: 'Dubai', destCountry: 'United Arab Emirates' },
      },
      ...overrides,
    });

    it('adds up the issued invoices in the window and leaves cancelled ones out', async () => {
      prisma.invoice.findMany.mockResolvedValue([
        row({ id: 'a' }),
        row({
          id: 'b',
          kind: 'CUSTOM',
          orderId: null,
          order: null,
          customLineDescription: 'Re-delivery attempt',
          taxableValue: 500.5,
          cgstAmount: 45.05,
          sgstAmount: 45.04,
          totalTax: 90.09,
          totalAmount: 590.59,
        }),
        row({ id: 'c', status: 'CANCELLED', totalAmount: 9999 }),
      ]);

      const out = await service.statement('cust-1', '2026-11-01', '2026-11-30');

      // The window is India time: midnight IST on the 1st to midnight IST after the 30th.
      expect(prisma.invoice.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            customerId: 'cust-1',
            invoiceDate: {
              gte: new Date('2026-10-31T18:30:00.000Z'),
              lt: new Date('2026-11-30T18:30:00.000Z'),
            },
          },
        }),
      );
      expect(out.period).toEqual({ kind: 'Monthly', label: 'November 2026' });
      expect(out.invoices.map((i) => i.id)).toEqual(['a', 'b']);
      expect(out.cancelledCount).toBe(1);
      expect(out.totals).toEqual(
        expect.objectContaining({
          taxableValue: 1500.5,
          cgstAmount: 135.05,
          sgstAmount: 135.04,
          totalTax: 270.09,
          totalAmount: 1770.59,
        }),
      );
      expect(out.invoices[0].description).toBe(
        'Shipment NW-26-000123 to Dubai, United Arab Emirates',
      );
      expect(out.invoices[1].description).toBe('Re-delivery attempt');
    });

    it('refuses a window that ends before it starts', async () => {
      await expect(
        service.statement('cust-1', '2026-11-30', '2026-11-01'),
      ).rejects.toThrow(BadRequestException);
    });

    it('404s for a customer that does not exist', async () => {
      prisma.customer.findUnique.mockResolvedValue(null);
      await expect(
        service.statement('nobody', '2026-11-01', '2026-11-30'),
      ).rejects.toThrow(/not found/);
    });
  });

  describe('box details on a custom invoice', () => {
    beforeEach(() => {
      // issueCustom reads the GST rate from config; unset means the 18% default.
      (config as unknown as { get: jest.Mock }).get = jest
        .fn()
        .mockReturnValue(undefined);
    });

    it('stores the boxes, prints them as contents, and bills only the amount given', async () => {
      await service.issueCustom(
        {
          customerId: 'cust-1',
          grossAmount: 1180,
          description: 'Packaging and handling',
          boxes: [
            {
              weightKg: 21.8,
              dimensions: '61*42*24',
              items: [
                {
                  description: 'Steel masala box sets',
                  quantity: 2,
                  rate: 850,
                },
                { description: '', quantity: 0, rate: 0 },
              ],
            },
          ],
        },
        'admin-1',
      );

      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.totalAmount).toBe(1180);
      expect(data.customBoxes).toEqual([
        {
          weightKg: 21.8,
          dimensions: '61*42*24',
          items: [
            { description: 'Steel masala box sets', quantity: 2, rate: 850 },
          ],
        },
      ]);
      expect(invoicePdf.render.mock.calls[0][1].boxes).toEqual(
        data.customBoxes,
      );
    });

    it('needs no admin when a customer cancellation bills the fee, and writes no audit row', async () => {
      await service.issueCustom(
        {
          customerId: 'cust-1',
          grossAmount: 500,
          description: 'Cancellation charge for order abcd1234',
        },
        null,
      );
      expect(
        prisma.invoice.create.mock.calls[0][0].data.issuedByAdminId,
      ).toBeNull();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });
  });

  describe('GST invoice builder', () => {
    beforeEach(() => {
      (config as unknown as { get: jest.Mock }).get = jest
        .fn()
        .mockReturnValue(undefined);
    });

    const shipment = {
      consignor: {
        name: 'Lakshmi Narayana',
        address: 'Plot 14, Kukatpally\nHyderabad 500072',
        phone: '+91 98480 22338',
        idLabel: 'AADHAAR NO.',
        idNumber: '4821 7730 1956',
      },
      consignee: {
        name: 'Sravani Kolli',
        address: '22 Wattle Street\nParramatta NSW 2150',
        country: 'Australia',
        phone: '+61 412 508 391',
      },
      countryOfOrigin: 'INDIA',
      awbNumber: '1Z84W7E60412938871',
      carrier: 'UPS',
      service: 'Express Saver',
      terms: 'FOR PERSONAL USE',
      chargeableWeightKg: 22,
    };

    it('keeps the optional buyer email and prints it', async () => {
      await service.issueCustom(
        {
          billTo: { name: 'Lakshmi Narayana', email: ' lakshmi@example.com ' },
          grossAmount: 9440,
          shipment,
        },
        'admin-1',
      );
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.customShipment).toMatchObject({
        billedToEmail: 'lakshmi@example.com',
      });
      expect(invoicePdf.render.mock.calls[0][1].recipientEmail).toBe(
        'lakshmi@example.com',
      );
    });

    it('bills typed details with no account, and prints consignor, consignee and the shipment', async () => {
      await service.issueCustom(
        {
          billTo: {
            name: 'Lakshmi Narayana',
            phone: '+91 98480 22338',
            gstin: '',
          },
          grossAmount: 9440,
          shipment,
        },
        'admin-1',
      );

      expect(prisma.customer.findUnique).not.toHaveBeenCalled();
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.customerId).toBeNull();
      expect(data.recipientName).toBe('Lakshmi Narayana');
      expect(data.recipientGstin).toBeNull();
      expect(data.customShipment).toMatchObject({
        billedWithoutAccount: true,
        awbNumber: '1Z84W7E60412938871',
      });
      // A description is made from the shipment when none was typed.
      expect(data.customLineDescription).toBe(
        'International courier charges, AWB 1Z84W7E60412938871, to Australia',
      );

      const extras = invoicePdf.render.mock.calls[0][1];
      expect(extras.consignor).toEqual({
        name: 'Lakshmi Narayana',
        addressLines: ['Plot 14, Kukatpally', 'Hyderabad 500072'],
        legalName: null,
        phone: '+91 98480 22338',
        email: null,
        idLine: 'AADHAAR NO. 4821 7730 1956',
      });
      expect(extras.consignee).toMatchObject({
        name: 'Sravani Kolli',
        country: 'Australia',
        addressLines: ['22 Wattle Street', 'Parramatta NSW 2150'],
      });
      expect(extras.shipments).toEqual([
        { trackingNumber: '1Z84W7E60412938871', providerName: 'UPS' },
      ]);
      expect(extras.weightKg).toBe(22);
      expect(extras.shipmentDetails).toEqual([
        { label: 'Origin', value: 'INDIA' },
        { label: 'Carrier', value: 'UPS' },
        { label: 'Service', value: 'Express Saver' },
        { label: 'Terms', value: 'FOR PERSONAL USE' },
      ]);
    });

    it('bills the consignor when no customer or bill-to is given', async () => {
      await service.issueCustom({ grossAmount: 500, shipment }, 'admin-1');

      expect(prisma.customer.findUnique).not.toHaveBeenCalled();
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.customerId).toBeNull();
      expect(data.recipientName).toBe('Lakshmi Narayana');
      expect(data.recipientPhone).toBe('+91 98480 22338');
    });

    it('prints the legal name as the billed name when one is given', async () => {
      await service.issueCustom(
        {
          grossAmount: 500,
          shipment: {
            ...shipment,
            consignor: {
              ...shipment.consignor,
              legalName: 'L N Traders Pvt Ltd',
            },
          },
        },
        'admin-1',
      );
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.recipientName).toBe('L N Traders Pvt Ltd');
    });

    it('refuses an invoice with no customer, no bill-to and no consignor', async () => {
      await expect(
        service.issueCustom(
          { grossAmount: 500, shipment: { ...shipment, consignor: null } },
          'admin-1',
        ),
      ).rejects.toThrow(/Pick a customer/);
      expect(prisma.invoice.create).not.toHaveBeenCalled();
    });

    it('prints the date typed, and refuses one in the future', async () => {
      await service.issueCustom(
        { grossAmount: 500, shipment, invoiceDate: '2026-04-02' },
        'admin-1',
      );
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.invoiceDate.toISOString().slice(0, 10)).toBe('2026-04-02');
      await expect(
        service.issueCustom(
          { grossAmount: 500, shipment, invoiceDate: '2099-01-01' },
          'admin-1',
        ),
      ).rejects.toThrow(/future/);
    });

    it('stores nothing extra on an ordinary custom invoice', async () => {
      await service.issueCustom(
        { customerId: 'cust-1', grossAmount: 500, description: 'Packaging' },
        'admin-1',
      );
      const data = prisma.invoice.create.mock.calls[0][0].data;
      expect(data.customShipment).toBe(Prisma.DbNull);
      expect(invoicePdf.render.mock.calls[0][1].consignor).toBeNull();
    });
  });

  describe('an amount added at the door', () => {
    it('is billed on the order invoice, taxed at the supply rate, with the contents listed', async () => {
      prisma.order.findUnique.mockResolvedValue(
        makeOrder({
          pickupRequest: {
            pickupState: 'Telangana',
            verifiedTaxableSubtotal: 600,
            verifiedGstAmount: 108,
            verifiedNationwideCut: 100,
            verifiedPrice: 808,
            verifiedWeightKg: 2,
            estimatedWeightKg: 2,
            verifiedPackages: [
              { weightKg: 2, lengthCm: 30, widthCm: 20, heightCm: 10 },
            ],
            doorDiscountAmount: null,
            doorSurchargeAmount: 118,
            doorSurchargeReason: 'Extra carton',
          },
          quote: {
            ...makeOrder().quote,
            items: [{ description: 'Pickles', quantity: 3, unitValue: 240 }],
            packages: null,
          },
          discountAmount: null,
          coupon: null,
        }),
      );

      await service.generateForOrder('order-1', 'admin-1');

      const data = prisma.invoice.create.mock.calls[0][0].data;
      // 118 at 18% inclusive is 100 taxable + 18 tax, on top of 600 + 108 + 100.
      expect(data.taxableValue).toBe(700);
      expect(data.totalTax).toBe(126);
      expect(data.nonTaxableCharges).toBe(100);
      expect(data.totalAmount).toBe(926);

      const extras = invoicePdf.render.mock.calls[0][1];
      // The consignee from the quote, beside Billed to.
      expect(extras.consignee).toEqual(
        expect.objectContaining({ country: 'United Arab Emirates' }),
      );
      expect(extras.addedAtDoor).toEqual({
        amount: 118,
        reason: 'Extra carton',
      });
      expect(extras.boxes).toEqual([
        {
          weightKg: 2,
          dimensions: '30*20*10',
          items: [{ description: 'Pickles', quantity: 3, rate: 240 }],
        },
      ]);
    });
  });
});
