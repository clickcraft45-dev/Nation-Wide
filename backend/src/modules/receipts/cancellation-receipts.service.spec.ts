import {
  CancellationReceiptsService,
  cancellationSettlement,
} from './cancellation-receipts.service';
import { cancellationOutcome } from './templates/cancellation-receipt-template';

describe('cancellationSettlement', () => {
  const paidAt = new Date('2026-11-20T10:00:00Z');

  it('refunds what was paid less the fee', () => {
    expect(
      cancellationSettlement({
        paidAmount: 4820,
        paidAt,
        refundedAmount: null,
        cancellationFee: 542,
      }),
    ).toEqual({ paid: 4820, fee: 542, refundDue: 4278, balanceDue: 0 });
  });

  it('leaves the fee owing when nothing was paid', () => {
    expect(
      cancellationSettlement({
        paidAmount: null,
        paidAt: null,
        refundedAmount: null,
        cancellationFee: 500,
      }),
    ).toEqual({ paid: 0, fee: 500, refundDue: 0, balanceDue: 500 });
  });

  it('does not count money already refunded as paid', () => {
    expect(
      cancellationSettlement({
        paidAmount: 3000,
        paidAt,
        refundedAmount: 3000,
        cancellationFee: 0,
      }),
    ).toEqual({ paid: 0, fee: 0, refundDue: 0, balanceDue: 0 });
  });

  it('ignores an amount recorded without a payment date (not actually paid)', () => {
    expect(
      cancellationSettlement({
        paidAmount: 2000,
        paidAt: null,
        refundedAmount: null,
        cancellationFee: 500,
      }).paid,
    ).toBe(0);
  });
});

describe('cancellationOutcome', () => {
  it('headlines the refund, the balance, or that nothing is left', () => {
    expect(cancellationOutcome({ refundDue: 4278, balanceDue: 0 }).tone).toBe(
      'refund',
    );
    expect(cancellationOutcome({ refundDue: 0, balanceDue: 500 }).tone).toBe(
      'due',
    );
    expect(cancellationOutcome({ refundDue: 0, balanceDue: 0 }).tone).toBe(
      'settled',
    );
  });
});

describe('CancellationReceiptsService', () => {
  const cancelledOrder = {
    id: 'order-1abcdef0',
    customerId: 'cust-1',
    status: 'CANCELLED',
    cancelledAt: new Date('2026-11-24T09:00:00Z'),
    cancellationReason: 'Recipient moved',
    cancellationFee: 542,
    paidAmount: 4820,
    paidAt: new Date('2026-11-20T10:00:00Z'),
    refundedAmount: null,
    customer: { name: 'Ravi Kumar', phone: '+919876500000' },
    shipments: [{ internalTrackingNumber: 'NW-26-000123' }],
    quote: { destCity: 'Toronto', destCountry: 'Canada' },
  };

  let prisma: {
    cancellationReceipt: {
      findUnique: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    order: { findUnique: jest.Mock; findMany: jest.Mock; count: jest.Mock };
    invoice: { findFirst: jest.Mock };
    auditLog: { create: jest.Mock };
    $queryRawUnsafe: jest.Mock;
  };
  let storage: { put: jest.Mock; get: jest.Mock };
  let service: CancellationReceiptsService;

  beforeEach(() => {
    prisma = {
      cancellationReceipt: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest
          .fn()
          .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({ id: 'cxl-1', createdAt: new Date(), ...data }),
          ),
        update: jest
          .fn()
          .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({ id: 'cxl-1', ...data }),
          ),
      },
      order: {
        findUnique: jest.fn().mockResolvedValue(cancelledOrder),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'inv-9',
          invoiceNumber: 'NW/2026-27/00139',
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ value: 3 }]),
    };
    storage = {
      put: jest.fn().mockResolvedValue({}),
      get: jest.fn().mockResolvedValue(Buffer.from('pdf')),
    };
    service = new CancellationReceiptsService(
      prisma as never,
      {
        get: jest.fn().mockResolvedValue({
          legalName: 'NationWide Logistics Pvt Ltd',
          gstin: '36AABCU9603R1ZM',
          address: 'Begumpet, Hyderabad',
          logoPath: null,
        }),
      } as never,
      storage as never,
    );
    // The PDF itself is covered by the template; here only the record matters.
    jest
      .spyOn(service as never, 'render' as never)
      .mockResolvedValue(Buffer.from('pdf') as never);
  });

  it('records the settlement, names the fee invoice, and stores the PDF', async () => {
    const receipt = await service.issueForOrder('order-1abcdef0', 'admin-1');

    expect(prisma.invoice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          customLineDescription: 'Cancellation charge for order order-1a',
        }),
      }),
    );
    const data = prisma.cancellationReceipt.create.mock.calls[0][0].data;
    expect(data).toEqual(
      expect.objectContaining({
        receiptNumber: 'CXL/2026-27/00003',
        feeInvoiceId: 'inv-9',
        orderReference: 'NW-26-000123',
        destination: 'Toronto, Canada',
        paidAmount: 4820,
        cancellationFee: 542,
        refundDue: 4278,
        balanceDue: 0,
        issuedByAdminId: 'admin-1',
      }),
    );
    expect(storage.put).toHaveBeenCalledWith(
      'cancellation-receipts/2026/11/CXL-2026-27-00003.pdf',
      expect.any(Buffer),
      'application/pdf',
    );
    expect(receipt.pdfPath).toBe(
      'cancellation-receipts/2026/11/CXL-2026-27-00003.pdf',
    );
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it('shows the refund the admin set, when given', async () => {
    await service.issueForOrder('order-1abcdef0', 'admin-1', {
      paid: 4820,
      kept: 1820,
    });
    expect(prisma.cancellationReceipt.create.mock.calls[0][0].data).toEqual(
      expect.objectContaining({
        paidAmount: 4820,
        cancellationFee: 1820,
        refundDue: 3000,
        balanceDue: 0,
      }),
    );
  });

  it('returns the receipt already issued instead of numbering a second one', async () => {
    prisma.cancellationReceipt.findUnique.mockResolvedValue({ id: 'cxl-old' });
    const receipt = await service.issueForOrder('order-1abcdef0', 'admin-1');
    expect(receipt).toEqual({ id: 'cxl-old' });
    expect(prisma.cancellationReceipt.create).not.toHaveBeenCalled();
  });

  it('refuses an order that is not cancelled', async () => {
    prisma.order.findUnique.mockResolvedValue({
      ...cancelledOrder,
      status: 'CONFIRMED',
      cancelledAt: null,
    });
    await expect(
      service.issueForOrder('order-1abcdef0', 'admin-1'),
    ).rejects.toThrow(/not cancelled/);
  });

  it('issues for a customer-cancelled order without naming an admin or writing an audit row', async () => {
    await service.issueForOrder('order-1abcdef0', null);
    expect(
      prisma.cancellationReceipt.create.mock.calls[0][0].data.issuedByAdminId,
    ).toBeNull();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('never throws from the cancel path', async () => {
    prisma.order.findUnique.mockRejectedValue(new Error('database down'));
    await expect(
      service.issueQuietly('order-1abcdef0', 'admin-1'),
    ).resolves.toBeUndefined();
  });

  it('issues the missing ones and counts what failed', async () => {
    prisma.order.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    prisma.order.findUnique
      .mockResolvedValueOnce(cancelledOrder)
      .mockRejectedValueOnce(new Error('bad row'));
    await expect(service.issueMissing('admin-1')).resolves.toEqual({
      issued: 1,
      failed: 1,
    });
  });
});
