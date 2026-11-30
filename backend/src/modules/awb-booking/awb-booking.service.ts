import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import type {
  AwbBookingDto,
  AwbBookingStatus,
  AwbLabelDto,
  AwbLabelParty,
  AwbPreviewDto,
  AwbProviderDto,
} from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../../database/storage.service';
import { ShipmentsService } from '../shipments/shipments.service';
import { InvoicesService } from '../invoices/invoices.service';
import { postJson } from './post-json';
import {
  XPRESION_ACCOUNTS,
  resolveAccount,
  type XpresionAccount,
} from './xpresion-accounts';
import {
  buildAwbEntryPayload,
  missingAwbFields,
  parseAwbEntryResponse,
  parseAwbSheet,
  redactPayload,
  type AttachedImage,
  type ParsedAwbEntryResponse,
} from './xpresion-payload';
import { xpresionAdapterClass } from '../provider-integration/adapters/xpresion/xpresion-shipping-provider.adapter';

/** Placeholder adapters (no scans) a provider row may have been made with, by code or by hand. */
const MANUAL_ADAPTERS = ['ManualShippingProviderAdapter', 'ManualAdapter'];

/** Long enough for a slow reseller; a booking is one call, never retried automatically. */
const BOOKING_TIMEOUT_MS = 45_000;

/** printawb only reads documents back, so a failed call is simply tried again by hand. */
const PRINT_TIMEOUT_MS = 30_000;

/** Network errors that prove the request never reached the provider, so nothing was booked. */
const NOT_SENT = new Set(['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN']);

export type AwbDocumentKind =
  'label' | 'performa' | 'boxLabel' | 'carrierLabel';

const BOOKING_LIST_SELECT = {
  id: true,
  orderId: true,
  providerCode: true,
  customerRefNo: true,
  status: true,
  awbNo: true,
  forwardingNo: true,
  message: true,
  mappedToShipment: true,
  createdByName: true,
  createdAt: true,
  // The documents themselves are not selected: only whether each exists (documentFlags), and the
  // bytes when one is downloaded.
} as const;

@Injectable()
export class AwbBookingService {
  private readonly logger = new Logger(AwbBookingService.name);
  /** Bookings on their way out right now, so a double click cannot send the same one twice. */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly storage: StorageService,
    private readonly shipments: ShipmentsService,
    private readonly invoices: InvoicesService,
  ) {}

  private accounts(): XpresionAccount[] {
    return XPRESION_ACCOUNTS.map((def) => resolveAccount(def, this.config));
  }

  private account(code: string): XpresionAccount {
    const account = this.accounts().find((a) => a.code === code.toUpperCase());
    if (!account)
      throw new BadRequestException(`Unknown AWB provider "${code}"`);
    return account;
  }

  providers(): AwbProviderDto[] {
    return this.accounts().map((a) => ({
      code: a.code,
      name: a.name,
      configured: a.configured,
      userId: a.userId,
      dialect: a.dialect,
    }));
  }

  /** The request that booking would send, with the password hidden. Sends nothing. */
  preview(input: unknown): AwbPreviewDto {
    const sheet = parseAwbSheet(input);
    const account = this.account(sheet.providerCode);
    const placeholders: AttachedImage[] = sheet.attachKycPhotos
      ? [
          { base64: '', type: 'JPG' },
          { base64: '', type: 'JPG' },
        ]
      : [];
    const payload = buildAwbEntryPayload(
      sheet,
      {
        userId: account.userId ?? '<not set>',
        password: '',
        customerCode: account.customerCode ?? '<not set>',
      },
      placeholders,
      account.dialect,
    );
    const shown = redactPayload(payload);
    // Said in words after redacting, which would otherwise report the placeholder text as a
    // "0 KB" image and look like an empty photo.
    if (sheet.attachKycPhotos) {
      shown.KYCImage = '<first ID photo from the pickup, attached at booking>';
      shown.KYCImage1 = '<second ID photo from the pickup, if there is one>';
    }
    return { url: account.url, payload: shown };
  }

  async book(
    input: unknown,
    actorId: string,
    force = false,
  ): Promise<AwbBookingDto> {
    const sheet = parseAwbSheet(input);
    const account = this.account(sheet.providerCode);
    if (!account.configured || !account.userId || !account.password) {
      throw new BadRequestException(
        `${account.name} is not set up for booking yet: its API login is missing on the server.`,
      );
    }
    const missing = missingAwbFields(sheet);
    if (missing.length > 0) {
      throw new BadRequestException(
        `Fill in before booking: ${missing.join(', ')}.`,
      );
    }
    if (sheet.orderId) {
      const order = await this.prisma.order.findUnique({
        where: { id: sheet.orderId },
        select: { id: true },
      });
      if (!order) throw new NotFoundException('That order no longer exists.');
    }

    const key = `${account.code}:${sheet.customerRefNo}`;
    if (this.inFlight.has(key)) {
      throw new ConflictException(
        'This booking is already being sent. Wait for its answer.',
      );
    }
    // One AWB per reference: a booked or possibly-booked one is not sent again by accident.
    const earlier = await this.prisma.awbBooking.findFirst({
      where: {
        providerCode: account.code,
        customerRefNo: sheet.customerRefNo,
        status: { in: ['SUCCESS', 'UNKNOWN'] },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (earlier && !force) {
      throw new ConflictException(
        earlier.status === 'SUCCESS'
          ? `Already booked with ${account.name}: AWB ${earlier.awbNo}. Change the customer ref no. to book another.`
          : `A booking with this ref no. got no clear answer from ${account.name}. Check their portal before booking again.`,
      );
    }

    this.inFlight.add(key);
    try {
      const images = sheet.attachKycPhotos
        ? await this.kycImages(sheet.orderId)
        : [];
      const payload = buildAwbEntryPayload(
        sheet,
        {
          userId: account.userId,
          password: account.password,
          customerCode: account.customerCode ?? account.userId,
        },
        images,
        account.dialect,
      );
      const outcome = await this.send(account, payload);
      const actor = await this.prisma.adminUser.findUnique({
        where: { id: actorId },
        select: { name: true, email: true },
      });

      const booking = await this.prisma.awbBooking.create({
        data: {
          orderId: sheet.orderId,
          providerCode: account.code,
          customerRefNo: sheet.customerRefNo,
          status: outcome.status,
          awbNo: outcome.parsed?.awbNo ?? null,
          forwardingNo: outcome.parsed?.forwardingNo ?? null,
          message: outcome.message,
          request: redactPayload(payload) as Prisma.InputJsonObject,
          response: (outcome.parsed?.summary ??
            (outcome.rawSnippet
              ? { raw: outcome.rawSnippet }
              : Prisma.JsonNull)) as Prisma.InputJsonObject,
          labelPdf: decode(outcome.parsed?.documents.label),
          performaPdf: decode(outcome.parsed?.documents.performa),
          boxLabelPdf: decode(outcome.parsed?.documents.boxLabel),
          carrierLabelPdf: decode(outcome.parsed?.documents.carrierLabel),
          createdById: actorId,
          createdByName: actor?.name ?? actor?.email ?? null,
        },
      });
      await this.prisma.auditLog.create({
        data: {
          actorId,
          action: 'AWB_BOOKING',
          entity: 'AwbBooking',
          entityId: booking.id,
          after: {
            providerCode: account.code,
            status: outcome.status,
            awbNo: booking.awbNo,
            orderId: sheet.orderId,
          },
        },
      });

      if (outcome.status === 'SUCCESS' && booking.awbNo && sheet.orderId) {
        const mapped = await this.mapToShipment(
          account,
          sheet.orderId,
          booking.awbNo,
          actorId,
        );
        if (mapped) {
          await this.prisma.awbBooking.update({
            where: { id: booking.id },
            data: { mappedToShipment: true },
          });
        }
      }
      return this.findOne(booking.id);
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async send(
    account: XpresionAccount,
    payload: Record<string, unknown>,
  ): Promise<{
    status: AwbBookingStatus;
    parsed: ParsedAwbEntryResponse | null;
    message: string | null;
    rawSnippet?: string;
  }> {
    let res: { status: number; body: string };
    try {
      res = await postJson(account.url, payload, BOOKING_TIMEOUT_MS);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      this.logger.warn(
        `AWB booking with ${account.code} did not complete: ${code || (err as Error).message}`,
      );
      return NOT_SENT.has(code)
        ? {
            status: 'FAILED',
            parsed: null,
            message: `Could not reach ${account.name} (${code}). Nothing was booked.`,
          }
        : {
            status: 'UNKNOWN',
            parsed: null,
            message: `No answer from ${account.name} (${(err as Error).message}). The AWB may have been created: check their portal before booking again.`,
          };
    }
    if (res.status >= 400) {
      return {
        status: 'FAILED',
        parsed: null,
        message: `${account.name} refused the request (HTTP ${res.status}).`,
        rawSnippet: res.body.slice(0, 2000),
      };
    }
    try {
      const parsed = parseAwbEntryResponse(res.body);
      return {
        status: parsed.ok ? 'SUCCESS' : 'FAILED',
        parsed,
        message: parsed.message,
      };
    } catch {
      return {
        status: 'UNKNOWN',
        parsed: null,
        message: `${account.name} answered with something unreadable. Check their portal before booking again.`,
        rawSnippet: res.body.slice(0, 2000),
      };
    }
  }

  /** The order's first two ID photos, as the API's KYCImage and KYCImage1. */
  private async kycImages(orderId: string | null): Promise<AttachedImage[]> {
    if (!orderId) return [];
    const pickup = await this.prisma.pickupRequest.findFirst({
      where: { orderId },
      select: { customerId: true },
    });
    if (!pickup) return [];
    const photos = await this.prisma.pickupPhoto.findMany({
      where: { customerId: pickup.customerId, kind: 'KYC' },
      orderBy: { createdAt: 'asc' },
      take: 2,
    });
    if (photos.length > 0 && !this.storage.isConfigured) {
      throw new BadRequestException(
        'Photo storage is not set up on this server, so the ID photos cannot be attached.',
      );
    }
    const out: AttachedImage[] = [];
    for (const photo of photos) {
      const bytes = await this.storage.get(photo.key);
      const ext = (photo.key.split('.').pop() ?? '').toUpperCase();
      out.push({
        base64: bytes.toString('base64'),
        type: ext === 'PDF' ? 'PDF' : ext === 'PNG' ? 'PNG' : 'JPG',
      });
    }
    return out;
  }

  /**
   * Puts the new AWB on the order's shipment, the same as staff mapping it by hand, so tracking
   * and the customer's GST invoice follow. Needs AWB_<CODE>_SHIPPING_PROVIDER_CODE to name the
   * tracking provider; without it the booking stands and staff map it from the order.
   */
  private async mapToShipment(
    account: XpresionAccount,
    orderId: string,
    awbNo: string,
    actorId: string,
  ): Promise<boolean> {
    try {
      const [provider, shipment] = await Promise.all([
        this.trackingProviderFor(account),
        this.prisma.shipment.findFirst({
          where: { orderId },
          orderBy: { createdAt: 'asc' },
        }),
      ]);
      if (!shipment) return false;
      await this.shipments.mapExternalTrackingNumber(
        shipment.internalTrackingNumber,
        provider.id,
        awbNo,
        actorId,
      );
      await this.invoices
        .sendAfterAwbMapped(shipment.internalTrackingNumber, actorId)
        .catch((err: Error) => {
          this.logger.warn(
            `AWB ${awbNo} mapped, but the invoice was not sent: ${err.message}`,
          );
        });
      return true;
    } catch (err) {
      this.logger.warn(
        `AWB ${awbNo} booked but not mapped to order ${orderId}: ${(err as Error).message}`,
      );
      return false;
    }
  }

  /**
   * The shipping_providers row a booked AWB is tracked under: the one configured (ICL by
   * default), else one named after the account, created the first time with the manual adapter,
   * which records the AWB without inventing scans until that reseller's tracking is wired.
   */
  private async trackingProviderFor(account: XpresionAccount) {
    const code = account.shippingProviderCode ?? account.code;
    // World First, Atlantic and United Express track live through their own Tracking API.
    // ICL has its own adapter (its tracking login and answer wrapper differ).
    const adapterClass =
      account.dialect === 'XPRESION'
        ? xpresionAdapterClass(account.code)
        : 'ICLShippingProviderAdapter';
    const existing = await this.prisma.shippingProvider.findUnique({
      where: { code },
    });
    if (existing) {
      // A row made before live tracking existed: switch it over, so its AWBs get scans.
      return MANUAL_ADAPTERS.includes(existing.adapterClass) &&
        adapterClass !== existing.adapterClass
        ? this.prisma.shippingProvider.update({
            where: { id: existing.id },
            data: { adapterClass },
          })
        : existing;
    }
    return this.prisma.shippingProvider.create({
      data: { code, name: account.name, adapterClass },
    });
  }

  async list(orderId?: string): Promise<AwbBookingDto[]> {
    const rows = await this.prisma.awbBooking.findMany({
      where: orderId ? { orderId } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: BOOKING_LIST_SELECT,
    });
    const docs = await this.documentFlags(rows.map((r) => r.id));
    return rows.map((r) => this.toDto(r, docs.get(r.id) ?? []));
  }

  async findOne(id: string): Promise<AwbBookingDto> {
    const row = await this.prisma.awbBooking.findUnique({
      where: { id },
      select: BOOKING_LIST_SELECT,
    });
    if (!row) throw new NotFoundException('Booking not found');
    const docs = await this.documentFlags([id]);
    return this.toDto(row, docs.get(id) ?? []);
  }

  async document(
    id: string,
    kind: AwbDocumentKind,
  ): Promise<{ bytes: Buffer; filename: string }> {
    const row = await this.prisma.awbBooking.findUnique({
      where: { id },
      select: {
        awbNo: true,
        customerRefNo: true,
        labelPdf: true,
        performaPdf: true,
        boxLabelPdf: true,
        carrierLabelPdf: true,
      },
    });
    const bytes =
      row &&
      {
        label: row.labelPdf,
        performa: row.performaPdf,
        boxLabel: row.boxLabelPdf,
        carrierLabel: row.carrierLabelPdf,
      }[kind];
    if (!row || !bytes)
      throw new NotFoundException(
        'That document was not sent back for this booking.',
      );
    return {
      bytes: Buffer.from(bytes),
      filename: `${kind}-${row.awbNo ?? row.customerRefNo}.pdf`,
    };
  }

  /**
   * Fetches a booked AWB's documents again from the provider's printawb (label, proforma, box
   * label) and keeps them on the booking, replacing only those that come back. It books nothing,
   * so it is safe to repeat; it is how a booking whose reply carried no PDF gets one.
   */
  async reprint(id: string, actorId: string): Promise<AwbBookingDto> {
    const row = await this.prisma.awbBooking.findUnique({
      where: { id },
      select: {
        providerCode: true,
        status: true,
        awbNo: true,
        forwardingNo: true,
      },
    });
    if (!row) throw new NotFoundException('Booking not found');
    if (row.status !== 'SUCCESS' || !row.awbNo) {
      throw new BadRequestException(
        'Only a booked AWB can be printed: this booking has no AWB number.',
      );
    }
    const account = this.account(row.providerCode);
    if (!account.configured || !account.userId || !account.password) {
      throw new BadRequestException(
        `${account.name} is not set up on this server: its API login is missing.`,
      );
    }
    // Two clicks, or two staff on the same order, ask the provider once.
    const key = `print:${id}`;
    if (this.inFlight.has(key)) {
      throw new ConflictException(
        'This AWB is already being fetched. Wait for its answer.',
      );
    }
    this.inFlight.add(key);
    try {
      return await this.fetchPrint(
        id,
        account,
        row.awbNo,
        row.forwardingNo,
        actorId,
      );
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async fetchPrint(
    id: string,
    account: XpresionAccount,
    awbNo: string,
    knownForwardingNo: string | null,
    actorId: string,
  ): Promise<AwbBookingDto> {
    const row = { awbNo, forwardingNo: knownForwardingNo };
    const payload: Record<string, unknown> = {
      // ICL's build spells the login key "UserId", the same as in its Awbentry.
      [account.dialect === 'ICL' ? 'UserId' : 'UserID']: account.userId,
      Password: account.password,
      CustomerCode: account.customerCode ?? account.userId,
      AWBNo: row.awbNo,
      RequiredPerforma: 'Y',
    };

    let res: { status: number; body: string };
    try {
      res = await postJson(account.printUrl, payload, PRINT_TIMEOUT_MS);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      this.logger.warn(
        `AWB print from ${account.code} failed: ${code ?? (err as Error).message}`,
      );
      throw new BadRequestException(
        `Could not reach ${account.name} (${code ?? (err as Error).message}). Try again in a minute.`,
      );
    }
    if (res.status >= 400) {
      throw new BadRequestException(
        `${account.name} refused the print request (HTTP ${res.status}).`,
      );
    }
    let parsed: ParsedAwbEntryResponse;
    try {
      parsed = parseAwbEntryResponse(res.body);
    } catch {
      throw new BadRequestException(
        `${account.name} answered the print request with something unreadable.`,
      );
    }
    if (!parsed.ok) {
      throw new BadRequestException(
        `${account.name} did not print AWB ${row.awbNo}: ${parsed.message}`,
      );
    }
    // Never file another shipment's documents under this booking.
    if (parsed.awbNo !== row.awbNo) {
      this.logger.warn(
        `AWB print from ${account.code}: asked for ${row.awbNo}, got ${parsed.awbNo}`,
      );
      throw new BadRequestException(
        `${account.name} sent back AWB ${parsed.awbNo} when asked for ${row.awbNo}. Nothing was saved.`,
      );
    }
    const docs = {
      labelPdf: decode(parsed.documents.label),
      performaPdf: decode(parsed.documents.performa),
      boxLabelPdf: decode(parsed.documents.boxLabel),
      carrierLabelPdf: decode(parsed.documents.carrierLabel),
    };
    const data = Object.fromEntries(
      Object.entries(docs).filter(([, bytes]) => bytes !== null),
    ) as Partial<Record<keyof typeof docs, Uint8Array<ArrayBuffer>>>;
    if (Object.keys(data).length === 0) {
      throw new BadRequestException(
        `${account.name} printed AWB ${row.awbNo} but sent no document back.`,
      );
    }
    await this.prisma.awbBooking.update({
      where: { id },
      data: {
        ...data,
        ...(!row.forwardingNo && parsed.forwardingNo
          ? { forwardingNo: parsed.forwardingNo }
          : {}),
      },
    });
    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'AWB_REPRINT',
        entity: 'AwbBooking',
        entityId: id,
        after: {
          providerCode: account.code,
          awbNo: row.awbNo,
          documents: Object.keys(data),
        },
      },
    });
    return this.findOne(id);
  }

  /** What our own NationWide label prints for a booked AWB, from the request as it was sent. */
  async labelData(id: string): Promise<AwbLabelDto> {
    const row = await this.prisma.awbBooking.findUnique({
      where: { id },
      select: {
        id: true,
        providerCode: true,
        customerRefNo: true,
        status: true,
        awbNo: true,
        forwardingNo: true,
        request: true,
        createdAt: true,
      },
    });
    if (!row) throw new NotFoundException('Booking not found');
    if (row.status !== 'SUCCESS' || !row.awbNo) {
      throw new BadRequestException(
        'Only a booked AWB has a label: this booking has no AWB number.',
      );
    }
    return labelFromRequest(row);
  }

  /** Which documents each booking holds, without reading the bytes. */
  private async documentFlags(ids: string[]): Promise<Map<string, string[]>> {
    if (ids.length === 0) return new Map();
    const flags = await this.prisma.$queryRaw<
      {
        id: string;
        label: boolean;
        performa: boolean;
        box_label: boolean;
        carrier_label: boolean;
      }[]
    >`
      SELECT id, label_pdf IS NOT NULL AS label, performa_pdf IS NOT NULL AS performa,
        box_label_pdf IS NOT NULL AS box_label, carrier_label_pdf IS NOT NULL AS carrier_label
      FROM awb_bookings WHERE id = ANY(${ids}::text[])`;
    return new Map(
      flags.map((f) => [
        f.id,
        [
          f.label && 'label',
          f.performa && 'performa',
          f.box_label && 'boxLabel',
          f.carrier_label && 'carrierLabel',
        ].filter(Boolean) as string[],
      ]),
    );
  }

  private toDto(
    r: {
      id: string;
      orderId: string | null;
      providerCode: string;
      customerRefNo: string;
      status: AwbBookingStatus;
      awbNo: string | null;
      forwardingNo: string | null;
      message: string | null;
      mappedToShipment: boolean;
      createdByName: string | null;
      createdAt: Date;
    },
    documents: string[],
  ): AwbBookingDto {
    return {
      id: r.id,
      orderId: r.orderId,
      providerCode: r.providerCode,
      providerName:
        XPRESION_ACCOUNTS.find((a) => a.code === r.providerCode)?.name ??
        r.providerCode,
      customerRefNo: r.customerRefNo,
      status: r.status,
      awbNo: r.awbNo,
      forwardingNo: r.forwardingNo,
      message: r.message,
      documents,
      mappedToShipment: r.mappedToShipment,
      createdByName: r.createdByName,
      createdAt: r.createdAt.toISOString(),
    };
  }
}

/**
 * The label's fields from the stored (redacted) Awbentry request. Field names are the
 * provider's, the same in both dialects for everything read here.
 */
export function labelFromRequest(row: {
  id: string;
  providerCode: string;
  customerRefNo: string;
  awbNo: string | null;
  forwardingNo: string | null;
  request: Prisma.JsonValue;
  createdAt: Date;
}): AwbLabelDto {
  const req =
    row.request &&
    typeof row.request === 'object' &&
    !Array.isArray(row.request)
      ? (row.request as Record<string, unknown>)
      : {};
  const text = (k: string) => {
    const v = req[k];
    return typeof v === 'string' || typeof v === 'number'
      ? String(v).trim()
      : '';
  };
  const party = (
    prefix: 'Shipper' | 'Consignee',
    country: string,
  ): AwbLabelParty => {
    const name = text(`${prefix}Name`);
    const contact = text(`${prefix}Contact`);
    return {
      name,
      contact: contact && contact !== name ? contact : '',
      address1: text(`${prefix}Add1`),
      address2: text(`${prefix}Add2`),
      city: text(`${prefix}City`),
      state: text(`${prefix}State`),
      pincode: text(`${prefix}Pin`),
      country,
      phone: text(`${prefix}Mobile`) || text(`${prefix}Telno`),
    };
  };
  const destination = text('DestinationName');
  return {
    bookingId: row.id,
    awbNo: row.awbNo ?? '',
    forwardingNo: row.forwardingNo,
    providerName:
      XPRESION_ACCOUNTS.find((a) => a.code === row.providerCode)?.name ??
      row.providerCode,
    vendorName: text('VendorName'),
    serviceName: text('ServiceName'),
    customerRefNo: row.customerRefNo,
    origin: text('OriginName'),
    destination,
    pieces: Number(text('Pieces')) || 1,
    weightKg: text('Weight'),
    doxSpx: text('Dox_Spx'),
    content: text('Content'),
    bookedAt: row.createdAt.toISOString(),
    shipper: party('Shipper', 'IN'),
    consignee: party('Consignee', destination),
  };
}

/** A base64 document from the reply, as bytes for a Bytes column; null when there is none. */
function decode(base64: string | undefined): Uint8Array<ArrayBuffer> | null {
  if (!base64) return null;
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const bytes = Buffer.from(clean, 'base64');
  return bytes.length > 0 ? new Uint8Array(bytes) : null;
}
