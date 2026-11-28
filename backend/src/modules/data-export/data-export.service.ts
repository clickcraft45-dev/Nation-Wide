import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DataExportSummaryDto } from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import {
  buildWorkbook,
  type Cell,
  type Sheet,
} from '../../common/xlsx/xlsx-writer';
import { statementBounds } from '../invoices/statement-period';
import {
  DATASETS,
  SECRET_FIELDS,
  type DatasetDef,
} from './data-export.datasets';

/** The calls this service makes on a model, whichever model it is. */
interface Delegate {
  findMany(args: {
    where?: object;
    include?: object;
    orderBy?: object[];
    skip?: number;
    take?: number;
  }): Promise<Record<string, unknown>[]>;
  count(args: { where?: object }): Promise<number>;
}

interface Column {
  header: string;
  read: (row: Record<string, unknown>) => Cell;
}

/** Excel holds at most 32,767 characters in a cell; a longer JSON payload is cut to fit. */
const CELL_LIMIT = 32_000;
const PAGE = 5_000;
const IST_MS = 5.5 * 60 * 60 * 1000;

/** The models a foreign key can point at that have a readable name worth a column of its own. */
const NAMED_MODELS = [
  'Customer',
  'AdminUser',
  'ShippingProvider',
  'RateProvider',
  'Order',
  'Shipment',
  'Invoice',
  'Coupon',
  'ExpenseCategory',
  'TrackingStatus',
] as const;
type NamedModel = (typeof NAMED_MODELS)[number];
type Lookups = Partial<Record<NamedModel, Map<string, string>>>;

/** "paidAmount" -> "Paid amount", "customerId" -> "Customer ID", "gstin" -> "GSTIN". */
export function headerFor(field: string): string {
  const words = field
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .map((w) => w.toLowerCase());
  const fixed = words.map((w) =>
    [
      'id',
      'gstin',
      'awb',
      'hs',
      'kyc',
      'pss',
      'url',
      'upi',
      'b2b',
      'nw',
      'gst',
      'pdf',
    ].includes(w)
      ? w.toUpperCase()
      : w,
  );
  const text = fixed.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A stored value as a spreadsheet cell: dates in India time, JSON as text, yes/no for flags. */
export function cellFor(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return new Date(value.getTime() + IST_MS)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return value;
  if (typeof value === 'bigint') return value.toString();
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > CELL_LIMIT
    ? `${text.slice(0, CELL_LIMIT)}… (cut to fit Excel)`
    : text;
}

/**
 * The admin Data export: every table of business records, as one Excel workbook with a sheet per
 * dataset. Each sheet has every column of its table (passwords, token hashes and stored PDF files
 * aside), and next to each link to a customer, staff member, order or carrier a column with its
 * name or number, so the sheet reads without looking ids up.
 */
@Injectable()
export class DataExportService {
  constructor(private readonly prisma: PrismaService) {}

  private delegate(model: string): Delegate {
    const name = model.charAt(0).toLowerCase() + model.slice(1);
    return (this.prisma as unknown as Record<string, Delegate>)[name];
  }

  private where(
    def: DatasetDef,
    from?: string,
    to?: string,
  ): object | undefined {
    if (!def.dated || !from || !to) return undefined;
    const { start, end } = statementBounds(from, to);
    return { createdAt: { gte: start, lt: end } };
  }

  async summary(from?: string, to?: string): Promise<DataExportSummaryDto> {
    checkRange(from, to);
    const datasets = await Promise.all(
      DATASETS.map(async (def) => ({
        key: def.key,
        label: def.label,
        group: def.group,
        description: def.description,
        dated: def.dated,
        count: await this.delegate(def.model).count({
          where: this.where(def, from, to),
        }),
      })),
    );
    return { datasets };
  }

  /** The workbook, plus the row count of each sheet for the audit log. */
  async workbook(
    keys: string[],
    from?: string,
    to?: string,
  ): Promise<{ file: Buffer; counts: Record<string, number> }> {
    checkRange(from, to);
    const unknown = keys.filter((k) => !DATASETS.some((d) => d.key === k));
    if (unknown.length) {
      throw new BadRequestException(`Unknown dataset: ${unknown.join(', ')}`);
    }
    const chosen = DATASETS.filter((d) => keys.includes(d.key));
    if (!chosen.length)
      throw new BadRequestException('Choose at least one dataset.');

    const lookups = await this.lookups(chosen);
    const sheets: Sheet[] = [];
    const counts: Record<string, number> = {};
    for (const def of chosen) {
      const columns = this.columns(def, lookups);
      const rows = await this.rows(def, from, to);
      counts[def.key] = rows.length;
      const extraHeaders =
        def.extra && rows.length ? Object.keys(def.extra(rows[0])) : [];
      sheets.push({
        name: def.label,
        rows: [
          [...columns.map((c) => c.header), ...extraHeaders],
          ...rows.map((row) => {
            const extra = def.extra ? def.extra(row) : {};
            return [
              ...columns.map((c) => c.read(row)),
              ...extraHeaders.map((h) => cellFor(extra[h])),
            ];
          }),
        ],
      });
    }
    return { file: buildWorkbook(sheets), counts };
  }

  private async rows(def: DatasetDef, from?: string, to?: string) {
    const all: Record<string, unknown>[] = [];
    for (let skip = 0; ; skip += PAGE) {
      const page = await this.delegate(def.model).findMany({
        where: this.where(def, from, to),
        ...(def.include ? { include: def.include } : {}),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip,
        take: PAGE,
      });
      all.push(...page);
      if (page.length < PAGE) return all;
    }
  }

  /** Every column of the table, from the schema, each followed by its readable name if it links. */
  private columns(def: DatasetDef, lookups: Lookups): Column[] {
    const model = modelOf(def.model);
    const links = new Map<string, { relation: string; target: NamedModel }>();
    for (const f of model.fields) {
      if (f.kind !== 'object' || f.relationFromFields?.length !== 1) continue;
      if ((NAMED_MODELS as readonly string[]).includes(f.type)) {
        links.set(f.relationFromFields[0], {
          relation: f.name,
          target: f.type as NamedModel,
        });
      }
    }
    const columns: Column[] = [];
    for (const f of model.fields) {
      if (
        f.kind === 'object' ||
        f.type === 'Bytes' ||
        SECRET_FIELDS.has(f.name)
      )
        continue;
      columns.push({
        header: headerFor(f.name),
        read: (row) => cellFor(row[f.name]),
      });
      const link = links.get(f.name);
      if (link) {
        const names = lookups[link.target];
        columns.push({
          header: `${headerFor(link.relation)} (${nameWord(link.target)})`,
          read: (row) => {
            const id = row[f.name];
            return typeof id === 'string' ? (names?.get(id) ?? null) : null;
          },
        });
      }
    }
    return columns;
  }

  /** Id -> readable name maps, for only the models the chosen sheets link to. */
  private async lookups(chosen: DatasetDef[]): Promise<Lookups> {
    const needed = new Set<NamedModel>();
    for (const def of chosen) {
      for (const f of modelOf(def.model).fields) {
        // Only a key held on this table: a customer's list of invoices is not a column.
        if (
          f.kind === 'object' &&
          f.relationFromFields?.length === 1 &&
          (NAMED_MODELS as readonly string[]).includes(f.type)
        ) {
          needed.add(f.type as NamedModel);
        }
      }
    }
    const out: Lookups = {};
    const pairs = (rows: { id: string; name: string | null | undefined }[]) =>
      new Map(rows.filter((r) => r.name).map((r) => [r.id, r.name as string]));

    if (needed.has('Customer')) {
      out.Customer = pairs(
        await this.prisma.customer.findMany({
          select: { id: true, name: true },
        }),
      );
    }
    if (needed.has('AdminUser')) {
      const users = await this.prisma.adminUser.findMany({
        select: { id: true, name: true, email: true },
      });
      out.AdminUser = pairs(
        users.map((u) => ({ id: u.id, name: u.name || u.email })),
      );
    }
    if (needed.has('ShippingProvider')) {
      out.ShippingProvider = pairs(
        await this.prisma.shippingProvider.findMany({
          select: { id: true, name: true },
        }),
      );
    }
    if (needed.has('RateProvider')) {
      out.RateProvider = pairs(
        await this.prisma.rateProvider.findMany({
          select: { id: true, name: true },
        }),
      );
    }
    if (needed.has('Shipment') || needed.has('Order')) {
      const shipments = await this.prisma.shipment.findMany({
        select: { id: true, orderId: true, internalTrackingNumber: true },
        orderBy: { sequenceNumber: 'asc' },
      });
      out.Shipment = pairs(
        shipments.map((s) => ({ id: s.id, name: s.internalTrackingNumber })),
      );
      const byOrder = new Map<string, string[]>();
      for (const s of shipments) {
        byOrder.set(s.orderId, [
          ...(byOrder.get(s.orderId) ?? []),
          s.internalTrackingNumber,
        ]);
      }
      out.Order = new Map(
        [...byOrder].map(([id, nws]) => [id, nws.join(', ')]),
      );
    }
    if (needed.has('Invoice')) {
      out.Invoice = pairs(
        (
          await this.prisma.invoice.findMany({
            select: { id: true, invoiceNumber: true },
          })
        ).map((i) => ({ id: i.id, name: i.invoiceNumber })),
      );
    }
    if (needed.has('Coupon')) {
      out.Coupon = pairs(
        (
          await this.prisma.coupon.findMany({
            select: { id: true, code: true },
          })
        ).map((c) => ({
          id: c.id,
          name: c.code,
        })),
      );
    }
    if (needed.has('ExpenseCategory')) {
      out.ExpenseCategory = pairs(
        await this.prisma.expenseCategory.findMany({
          select: { id: true, name: true },
        }),
      );
    }
    if (needed.has('TrackingStatus')) {
      out.TrackingStatus = pairs(
        (
          await this.prisma.trackingStatus.findMany({
            select: { id: true, displayLabel: true },
          })
        ).map((t) => ({ id: t.id, name: t.displayLabel })),
      );
    }
    return out;
  }
}

function modelOf(name: string) {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === name);
  if (!model) throw new Error(`No model ${name} in the schema`);
  return model;
}

function nameWord(target: NamedModel): string {
  if (target === 'Order' || target === 'Shipment') return 'NW number';
  if (target === 'Invoice') return 'number';
  if (target === 'Coupon') return 'code';
  if (target === 'TrackingStatus') return 'status';
  return 'name';
}

function checkRange(from?: string, to?: string) {
  if (!from && !to) return;
  if (!from || !to)
    throw new BadRequestException('Give both dates, or neither for all time.');
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!iso.test(from) || !iso.test(to)) {
    throw new BadRequestException('Dates must be YYYY-MM-DD.');
  }
  if (from > to)
    throw new BadRequestException('The start date is after the end date.');
}
