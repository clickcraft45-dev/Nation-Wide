import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AccountErasureService } from './account-erasure.service';

type Model = Record<string, jest.Mock>;

/**
 * A Prisma stand-in where every model method exists and records its calls. Reads return empty
 * results unless a test says otherwise; $transaction runs the callback against the same mock.
 */
function makePrisma() {
  const models = new Map<string, Model>();
  const model = (name: string): Model => {
    if (!models.has(name)) {
      models.set(name, {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        findUniqueOrThrow: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        delete: jest.fn().mockResolvedValue({}),
        create: jest.fn().mockResolvedValue({}),
      });
    }
    return models.get(name)!;
  };
  const prisma: Record<string, unknown> = new Proxy(
    {},
    {
      get: (_t, key: string) =>
        key === '$transaction'
          ? (fn: (tx: unknown) => unknown) => fn(prisma)
          : model(key),
    },
  );
  return { prisma, model };
}

describe('AccountErasureService', () => {
  let db: ReturnType<typeof makePrisma>;
  let storage: { delete: jest.Mock };
  let service: AccountErasureService;

  beforeEach(() => {
    db = makePrisma();
    storage = { delete: jest.fn().mockResolvedValue(undefined) };
    service = new AccountErasureService(db.prisma as never, storage as never);
  });

  describe('customers', () => {
    const customer = {
      id: 'cust-1',
      name: 'Ravi Kumar',
      email: 'ravi@example.in',
      phone: '+919876500000',
    };

    beforeEach(() => {
      db.model('customer').findUnique.mockResolvedValue(customer);
      db.model('customer').findUniqueOrThrow.mockResolvedValue(customer);
      db.model('order').findMany.mockResolvedValue([{ id: 'order-1' }]);
      db.model('quote').findMany.mockResolvedValue([{ id: 'quote-1' }]);
      db.model('pickupRequest').findMany.mockResolvedValue([{ id: 'pr-1' }]);
      db.model('shipment').findMany.mockResolvedValue([{ id: 'ship-1' }]);
      db.model('invoice').count.mockResolvedValue(3);
      db.model('pickupPhoto').findMany.mockResolvedValue([
        { key: 'photos/kyc-1.jpg' },
      ]);
      db.model('receipt').findMany.mockResolvedValue([
        { pdfPath: 'receipts/r1.pdf' },
      ]);
    });

    it('counts what would go and what stays before anything is touched', async () => {
      const preview = await service.previewCustomer('cust-1');
      expect(preview).toEqual(
        expect.objectContaining({
          confirmWith: 'Ravi Kumar',
          invoicesKept: 3,
          erased: expect.objectContaining({
            orders: 1,
            quotes: 1,
            pickups: 1,
            shipments: 1,
          }),
        }),
      );
      expect(db.model('customer').delete).not.toHaveBeenCalled();
    });

    it('refuses without the name typed, and erases nothing', async () => {
      await expect(
        service.forceDeleteCustomer('cust-1', 'someone else', 'admin-1'),
      ).rejects.toThrow(BadRequestException);
      expect(db.model('order').deleteMany).not.toHaveBeenCalled();
      expect(db.model('customer').delete).not.toHaveBeenCalled();
    });

    it('erases the account and its records but keeps the GST invoices, unlinked', async () => {
      const out = await service.forceDeleteCustomer(
        'cust-1',
        '  ravi KUMAR ',
        'admin-1',
      );

      // Kept: unlinked from the customer and the erased order, never deleted.
      expect(db.model('invoice').updateMany).toHaveBeenCalledWith({
        where: { customerId: 'cust-1' },
        data: { customerId: null },
      });
      expect(db.model('invoice').updateMany).toHaveBeenCalledWith({
        where: { orderId: { in: ['order-1'] } },
        data: { orderId: null },
      });
      expect(db.model('invoiceLine').updateMany).toHaveBeenCalledWith({
        where: { orderId: { in: ['order-1'] } },
        data: { orderId: null },
      });
      expect(db.model('invoice').deleteMany).not.toHaveBeenCalled();

      // Gone.
      expect(db.model('order').deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['order-1'] } },
      });
      expect(db.model('quote').deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['quote-1'] } },
      });
      expect(db.model('pickupRequest').deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['pr-1'] } },
      });
      expect(db.model('shipment').deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['ship-1'] } },
      });
      expect(db.model('receipt').deleteMany).toHaveBeenCalled();
      expect(db.model('notification').deleteMany).toHaveBeenCalledWith({
        where: { customerId: 'cust-1' },
      });
      expect(db.model('customer').delete).toHaveBeenCalledWith({
        where: { id: 'cust-1' },
      });

      // The record of the erasure holds counts, not the personal data that was erased.
      const audit = db.model('auditLog').create.mock.calls[0][0].data;
      expect(audit).toEqual(
        expect.objectContaining({
          actorId: 'admin-1',
          action: 'CUSTOMER_FORCE_DELETED',
          entityId: 'cust-1',
        }),
      );
      expect(JSON.stringify(audit)).not.toMatch(/Ravi|ravi@|9876500000/);

      // Their stored files go too.
      expect(storage.delete).toHaveBeenCalledWith('photos/kyc-1.jpg');
      expect(storage.delete).toHaveBeenCalledWith('receipts/r1.pdf');
      expect(out.invoicesKept).toBe(3);
    });

    it('breaks the quote and rate option link before deleting either', async () => {
      await service.forceDeleteCustomer('cust-1', 'Ravi Kumar', 'admin-1');
      const unlink = db.model('quote').updateMany.mock.invocationCallOrder[0];
      const options =
        db.model('rateQuoteOption').deleteMany.mock.invocationCallOrder[0];
      const quotes = db.model('quote').deleteMany.mock.invocationCallOrder[0];
      const orders = db.model('order').deleteMany.mock.invocationCallOrder[0];
      expect(unlink).toBeLessThan(options);
      expect(options).toBeLessThan(quotes);
      expect(quotes).toBeLessThan(orders);
    });

    it('does not fail the erasure when a stored file cannot be removed', async () => {
      storage.delete.mockRejectedValue(new Error('S3 down'));
      await expect(
        service.forceDeleteCustomer('cust-1', 'Ravi Kumar', 'admin-1'),
      ).resolves.toBeDefined();
    });
  });

  describe('staff and pickup partners', () => {
    const partner = {
      id: 'partner-1',
      name: 'Suresh Yadav',
      email: 'suresh@nationwidelogistics.co',
      role: 'PICKUP_PARTNER',
      isActive: true,
    };

    beforeEach(() => {
      db.model('adminUser').findUnique.mockResolvedValue(partner);
      db.model('adminUser').count.mockResolvedValue(3);
    });

    it('returns their pickups to the queue, clears their name and re-attributes required records', async () => {
      await service.forceDeleteStaff(
        'partner-1',
        'Suresh Yadav',
        'admin-1',
        'ADMIN',
      );

      expect(db.model('pickupRequest').updateMany).toHaveBeenCalledWith({
        where: {
          assignedPartnerId: 'partner-1',
          status: { in: ['ASSIGNED', 'SCHEDULED', 'OUT_FOR_PICKUP'] },
        },
        data: {
          assignedPartnerId: null,
          assignedAt: null,
          acceptedAt: null,
          status: 'PENDING_ASSIGNMENT',
        },
      });
      expect(db.model('order').updateMany).toHaveBeenCalledWith({
        where: { paymentMarkedByAdminId: 'partner-1' },
        data: { paymentMarkedByAdminId: null },
      });
      expect(db.model('expense').updateMany).toHaveBeenCalledWith({
        where: { recordedByAdminId: 'partner-1' },
        data: { recordedByAdminId: 'admin-1' },
      });
      expect(db.model('rateCard').updateMany).toHaveBeenCalledWith({
        where: { createdByAdminId: 'partner-1' },
        data: { createdByAdminId: 'admin-1' },
      });
      expect(db.model('order').deleteMany).not.toHaveBeenCalled();
      expect(db.model('auditLog').deleteMany).toHaveBeenCalledWith({
        where: { OR: [{ actorId: 'partner-1' }, { entityId: 'partner-1' }] },
      });
      expect(db.model('adminUser').delete).toHaveBeenCalledWith({
        where: { id: 'partner-1' },
      });
      expect(db.model('auditLog').create.mock.calls[0][0].data.action).toBe(
        'PICKUP_PARTNER_FORCE_DELETED',
      );
    });

    it('accepts the email as confirmation too', async () => {
      await expect(
        service.forceDeleteStaff(
          'partner-1',
          'SURESH@nationwidelogistics.co',
          'admin-1',
          'ADMIN',
        ),
      ).resolves.toBeDefined();
    });

    it('never deletes your own account', async () => {
      await expect(
        service.forceDeleteStaff(
          'partner-1',
          'Suresh Yadav',
          'partner-1',
          'ADMIN',
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(db.model('adminUser').delete).not.toHaveBeenCalled();
    });

    it('never deletes the last active admin', async () => {
      db.model('adminUser').findUnique.mockResolvedValue({
        ...partner,
        role: 'ADMIN',
      });
      db.model('adminUser').count.mockResolvedValue(1);
      await expect(
        service.forceDeleteStaff(
          'partner-1',
          'Suresh Yadav',
          'admin-1',
          'ADMIN',
        ),
      ).rejects.toThrow(/last active admin/);
    });

    it('leaves a super admin to a super admin', async () => {
      db.model('adminUser').findUnique.mockResolvedValue({
        ...partner,
        role: 'SUPER_ADMIN',
      });
      await expect(
        service.forceDeleteStaff(
          'partner-1',
          'Suresh Yadav',
          'admin-1',
          'ADMIN',
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
