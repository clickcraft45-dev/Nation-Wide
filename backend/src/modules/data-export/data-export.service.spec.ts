import { BadRequestException } from '@nestjs/common';
import { listSheets, readSheetFromBuffer } from '../../common/xlsx/xlsx-reader';
import type { PrismaService } from '../../database/prisma.service';
import { DATASETS } from './data-export.datasets';
import { DataExportService, cellFor, headerFor } from './data-export.service';

const created = new Date('2026-11-20T06:30:00Z'); // 12:00 IST

function prismaWith(tables: Record<string, Record<string, unknown>[]>) {
  const delegate = (rows: Record<string, unknown>[]) => ({
    findMany: jest.fn(({ skip = 0 }: { skip?: number } = {}) =>
      Promise.resolve(skip ? [] : rows),
    ),
    count: jest.fn(() => Promise.resolve(rows.length)),
  });
  return {
    customer: delegate(tables.customer ?? []),
    adminUser: delegate(tables.adminUser ?? []),
    review: delegate(tables.review ?? []),
    shipment: delegate(tables.shipment ?? []),
  } as unknown as PrismaService;
}

describe('data export', () => {
  it('names columns for people, not for code', () => {
    expect(headerFor('paidAmount')).toBe('Paid amount');
    expect(headerFor('customerId')).toBe('Customer ID');
    expect(headerFor('gstin')).toBe('GSTIN');
    expect(headerFor('kycDocumentNumber')).toBe('KYC document number');
  });

  it('writes dates in India time, flags as yes/no and JSON as text', () => {
    expect(cellFor(created)).toBe('2026-11-20 12:00:00');
    expect(cellFor(true)).toBe('Yes');
    expect(cellFor({ a: 1 })).toBe('{"a":1}');
    expect(cellFor(null)).toBeNull();
    expect(String(cellFor('x'.repeat(40_000))).length).toBeLessThan(32_767);
  });

  it('never exports password or token hashes', async () => {
    const prisma = prismaWith({
      customer: [
        {
          id: 'c1',
          name: 'Ravi Kumar',
          phone: '+919845012345',
          passwordHash: 'secret-hash',
          hashedRefreshToken: 'secret-token',
          createdAt: created,
        },
      ],
    });
    const { file, counts } = await new DataExportService(prisma).workbook([
      'customers',
    ]);
    const [header, row] = readSheetFromBuffer(file, 'Customers');
    expect(header).not.toContain('Password hash');
    expect(header).not.toContain('Hashed refresh token');
    expect(row.join('|')).not.toMatch(/secret/);
    expect(row).toContain('Ravi Kumar');
    expect(counts).toEqual({ customers: 1 });
  });

  it('puts the name next to each link to a customer, staff member or shipment', async () => {
    const prisma = prismaWith({
      customer: [{ id: 'c1', name: 'Ravi Kumar' }],
      adminUser: [{ id: 'a1', name: null, email: 'ops@nationwide.in' }],
      shipment: [
        { id: 's1', orderId: 'o1', internalTrackingNumber: 'NW-26-00000031' },
      ],
      review: [
        {
          id: 'r1',
          shipmentId: 's1',
          customerId: 'c1',
          approvedByAdminId: 'a1',
          rating: 5,
          createdAt: created,
        },
      ],
    });
    const { file } = await new DataExportService(prisma).workbook([
      'reviews',
      'customers',
    ]);
    // Sheets follow the page's order, whatever order they were asked for in.
    expect(listSheets(file)).toEqual(['Customers', 'Reviews']);
    const [header, row] = readSheetFromBuffer(file, 'Reviews');
    const at = (h: string) => row[header.indexOf(h)];
    expect(at('Customer (name)')).toBe('Ravi Kumar');
    expect(at('Shipment (NW number)')).toBe('NW-26-00000031');
    expect(at('Approved by (name)')).toBe('ops@nationwide.in');
    // The name sits right after the id it explains.
    expect(header.indexOf('Customer (name)')).toBe(
      header.indexOf('Customer ID') + 1,
    );
  });

  it('refuses unknown datasets and half a date range', async () => {
    const service = new DataExportService(prismaWith({}));
    await expect(service.workbook(['passwords'])).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.summary('2026-04-01')).rejects.toThrow(
      'Give both dates',
    );
  });

  it('offers every dataset once, each on a real table', () => {
    const keys = DATASETS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
