import { BadRequestException } from '@nestjs/common';
import {
  AWB_FEDEX_FIELDS,
  AWB_UPS_FIELDS,
  type AwbParty,
  type AwbSheet,
} from '@nationwide/shared-types';

/*
 * The AWB sheet in, the Xpresion Awbentry request out, and its reply read back. Pure functions:
 * no network, no database, so every field mapping is covered by unit tests rather than by a
 * booking against a live account.
 */

const MAX_TEXT = 500;
const MAX_ROWS = 200;

const str = (v: unknown, field: string): string => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' && typeof v !== 'number') {
    throw new BadRequestException(`${field} must be text`);
  }
  const s = String(v).trim();
  if (s.length > MAX_TEXT)
    throw new BadRequestException(`${field} is too long`);
  return s;
};
const bool = (v: unknown): boolean => v === true || v === 'true' || v === 1;
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const rows = (v: unknown, field: string): Record<string, unknown>[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v))
    throw new BadRequestException(`${field} must be a list`);
  if (v.length > MAX_ROWS)
    throw new BadRequestException(`${field} has too many rows`);
  return v.map(obj);
};

const PARTY_KEYS: (keyof AwbParty)[] = [
  'name',
  'contact',
  'address1',
  'address2',
  'city',
  'state',
  'pincode',
  'telephone',
  'mobile',
  'email',
  'country',
  'iecNo',
  'documentType',
  'documentNo',
];

function party(v: unknown, field: string): AwbParty {
  const o = obj(v);
  return Object.fromEntries(
    PARTY_KEYS.map((k) => [k, str(o[k], `${field}.${k}`)]),
  ) as unknown as AwbParty;
}

function stringMap(
  v: unknown,
  allowed: string[],
  field: string,
): Record<string, string> {
  const o = obj(v);
  return Object.fromEntries(
    allowed.map((k) => [k, str(o[k], `${field}.${k}`)]),
  );
}

/** The request body, checked and normalised: every leaf a trimmed string or a boolean. */
export function parseAwbSheet(input: unknown): AwbSheet {
  const o = obj(input);
  const charges = obj(o.charges);
  const gst = obj(o.gst);
  const sheet: AwbSheet = {
    providerCode: str(o.providerCode, 'providerCode').toUpperCase(),
    orderId: str(o.orderId, 'orderId') || null,
    customerRefNo: str(o.customerRefNo, 'customerRefNo'),
    originName: str(o.originName, 'originName'),
    destinationName: str(o.destinationName, 'destinationName'),
    shipper: party(o.shipper, 'shipper'),
    consignee: party(o.consignee, 'consignee'),
    buyerSameAsConsignee:
      o.buyerSameAsConsignee === undefined
        ? true
        : bool(o.buyerSameAsConsignee),
    buyer: party(o.buyer, 'buyer'),
    buyerType: str(o.buyerType, 'buyerType'),
    instruction: str(o.instruction, 'instruction'),
    vendorName: str(o.vendorName, 'vendorName'),
    serviceName: str(o.serviceName, 'serviceName'),
    productCode: str(o.productCode, 'productCode'),
    doxSpx: str(o.doxSpx, 'doxSpx').toUpperCase() === 'DOX' ? 'DOX' : 'SPX',
    content: str(o.content, 'content'),
    currency: str(o.currency, 'currency') || 'INR',
    shipmentValue: str(o.shipmentValue, 'shipmentValue'),
    codAmount: str(o.codAmount, 'codAmount'),
    csbType: str(o.csbType, 'csbType'),
    termOfInvoice: str(o.termOfInvoice, 'termOfInvoice'),
    invoiceNo: str(o.invoiceNo, 'invoiceNo'),
    invoiceDate: str(o.invoiceDate, 'invoiceDate'),
    companyCode: str(o.companyCode, 'companyCode'),
    isCommercial: bool(o.isCommercial),
    isMedical: bool(o.isMedical),
    otp: str(o.otp, 'otp'),
    lspType: str(o.lspType, 'lspType'),
    requirePerforma:
      o.requirePerforma === undefined ? true : bool(o.requirePerforma),
    requireLabel: o.requireLabel === undefined ? true : bool(o.requireLabel),
    kycDocumentType: str(o.kycDocumentType, 'kycDocumentType'),
    attachKycPhotos: bool(o.attachKycPhotos),
    businessType: str(o.businessType, 'businessType').toUpperCase(),
    selfInvoice: bool(o.selfInvoice),
    exportReason: str(o.exportReason, 'exportReason'),
    eawbNo: str(o.eawbNo, 'eawbNo'),
    eawbDate: str(o.eawbDate, 'eawbDate'),
    eawbExpDate: str(o.eawbExpDate, 'eawbExpDate'),
    pieces: rows(o.pieces, 'pieces').map((p, i) => ({
      count: str(p.count, `pieces[${i}].count`) || '1',
      weightKg: str(p.weightKg, `pieces[${i}].weightKg`),
      lengthCm: str(p.lengthCm, `pieces[${i}].lengthCm`),
      widthCm: str(p.widthCm, `pieces[${i}].widthCm`),
      heightCm: str(p.heightCm, `pieces[${i}].heightCm`),
    })),
    contents: rows(o.contents, 'contents').map((c, i) => ({
      box: str(c.box, `contents[${i}].box`),
      description: str(c.description, `contents[${i}].description`),
      hsCode: str(c.hsCode, `contents[${i}].hsCode`),
      quantity: str(c.quantity, `contents[${i}].quantity`),
      unit: str(c.unit, `contents[${i}].unit`),
      rate: str(c.rate, `contents[${i}].rate`),
      weightKg: str(c.weightKg, `contents[${i}].weightKg`),
      igstPercent: str(c.igstPercent, `contents[${i}].igstPercent`),
    })),
    charges: {
      discount: str(charges.discount, 'charges.discount'),
      freight: str(charges.freight, 'charges.freight'),
      insurance: str(charges.insurance, 'charges.insurance'),
      other: str(charges.other, 'charges.other'),
      specify: str(charges.specify, 'charges.specify'),
    },
    gst: {
      gstInvoice: str(gst.gstInvoice, 'gst.gstInvoice'),
      lutIgst: str(gst.lutIgst, 'gst.lutIgst'),
      totalIgst: str(gst.totalIgst, 'gst.totalIgst'),
      bankAdCode: str(gst.bankAdCode, 'gst.bankAdCode'),
      bankAccount: str(gst.bankAccount, 'gst.bankAccount'),
      bankIfsc: str(gst.bankIfsc, 'gst.bankIfsc'),
      lutNumber: str(gst.lutNumber, 'gst.lutNumber'),
      exchangeRate: str(gst.exchangeRate, 'gst.exchangeRate'),
      firm: str(gst.firm, 'gst.firm'),
      nfei: str(gst.nfei, 'gst.nfei'),
      payOfIgst: str(gst.payOfIgst, 'gst.payOfIgst'),
      eCommerce: str(gst.eCommerce, 'gst.eCommerce'),
      meisScheme: str(gst.meisScheme, 'gst.meisScheme'),
      format: str(gst.format, 'gst.format'),
      iecNo: str(gst.iecNo, 'gst.iecNo'),
      lutIssueDate: str(gst.lutIssueDate, 'gst.lutIssueDate'),
      lutTillDate: str(gst.lutTillDate, 'gst.lutTillDate'),
    },
    fedex: stringMap(
      o.fedex,
      AWB_FEDEX_FIELDS.map(([k]) => k),
      'fedex',
    ),
    ups: stringMap(
      o.ups,
      AWB_UPS_FIELDS.map(([k]) => k),
      'ups',
    ),
  };
  return sheet;
}

/** What the provider will refuse without, in the order staff see the fields. */
export function missingAwbFields(sheet: AwbSheet): string[] {
  const missing: string[] = [];
  const need = (label: string, v: string) => {
    if (!v.trim()) missing.push(label);
  };
  need('Customer ref no.', sheet.customerRefNo);
  need('Origin', sheet.originName);
  need('Destination', sheet.destinationName);
  need('Shipper name', sheet.shipper.name);
  need('Shipper address 1', sheet.shipper.address1);
  need('Shipper city', sheet.shipper.city);
  need('Shipper pincode', sheet.shipper.pincode);
  need('Shipper mobile', sheet.shipper.mobile || sheet.shipper.telephone);
  need('Consignee name', sheet.consignee.name);
  need('Consignee address 1', sheet.consignee.address1);
  need('Consignee city', sheet.consignee.city);
  need('Consignee pincode', sheet.consignee.pincode);
  need(
    'Consignee telephone',
    sheet.consignee.telephone || sheet.consignee.mobile,
  );
  need('Vendor', sheet.vendorName);
  need('Service', sheet.serviceName);
  need('Product code', sheet.productCode);
  need('Content', sheet.content);
  need('Shipment value', sheet.shipmentValue);
  if (
    sheet.pieces.length === 0 ||
    sheet.pieces.some((p) => !(Number(p.weightKg) > 0))
  ) {
    missing.push('A weight for every box');
  }
  if (sheet.doxSpx === 'SPX' && sheet.contents.length === 0)
    missing.push('At least one content line');
  return missing;
}

const n = (v: string, digits: number) => {
  const num = Number(v);
  return Number.isFinite(num) && v.trim() !== ''
    ? num.toFixed(digits)
    : (0).toFixed(digits);
};
const kg = (v: string) => n(v, 3);
const money = (v: string) => n(v, 2);

/** YYYY-MM-DD (from a date field) to the DD/MM/YYYY Xpresion expects; anything else as typed. */
export function toXpresionDate(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  return m ? `${m[3]}/${m[2]}/${m[1]}` : v.trim();
}

const yn = (b: boolean) => (b ? 'y' : 'n');

export interface XpresionCredentials {
  userId: string;
  password: string;
  customerCode: string;
}

/** An image sent with the booking: base64 data and the type the API names ("PDF", "JPG"). */
export interface AttachedImage {
  base64: string;
  type: string;
}

/** Total actual weight of the boxes, the AWB's "Weight". */
export function totalWeightKg(sheet: AwbSheet): number {
  return sheet.pieces.reduce(
    (s, p) => s + (Number(p.weightKg) || 0) * pieceCount(p),
    0,
  );
}

/** How many pieces a dimensions row stands for: a whole number, at least 1, at most 500. */
export function pieceCount(p: { count?: string }): number {
  const n = Math.floor(Number(p.count ?? '1'));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 500) : 1;
}

/**
 * The Awbentry request exactly as the providers document it. Field names and casing are theirs
 * (Performa, RequiredLable, TermofInvoice), and every value is a string except the two flags they
 * send as numbers.
 */
export function buildAwbEntryPayload(
  sheet: AwbSheet,
  creds: XpresionCredentials,
  images: AttachedImage[] = [],
  dialect: 'XPRESION' | 'ICL' = 'XPRESION',
): Record<string, unknown> {
  const payload = buildXpresionPayload(sheet, creds, images);
  if (dialect !== 'ICL') return payload;
  // ICL's build, per their own request sample: the login key is "UserId", the CSB type is
  // written without a space ("CSB4"), and two fields are added (their spelling).
  const { UserID, ...rest } = payload;
  return {
    UserId: UserID,
    ...rest,
    CSBType: sheet.csbType.replace(/\s+/g, ''),
    Buisness_Type: sheet.businessType || 'B2C',
    Selfinvoice: sheet.selfInvoice ? 1 : 0,
  };
}

function buildXpresionPayload(
  sheet: AwbSheet,
  creds: XpresionCredentials,
  images: AttachedImage[],
): Record<string, unknown> {
  const s = sheet;
  const buyer = s.buyerSameAsConsignee ? s.consignee : s.buyer;
  const bso: Record<string, string> = {};
  const fedex: Record<string, unknown> = {};
  for (const [key] of AWB_FEDEX_FIELDS) {
    const value = s.fedex[key] ?? '';
    if (key.startsWith('bso.')) bso[key.slice(4)] = value;
    else fedex[key] = value;
  }
  // The API's own defaults for the flags it documents as "0" rather than "".
  if (!fedex.chkSatdelv) fedex.chkSatdelv = '0';
  if (!fedex.chkAlcohol) fedex.chkAlcohol = '0';
  if (!bso.chkBSOBroker) bso.chkBSOBroker = '0';
  fedex.bsobroker = bso;

  const ups: Record<string, string> = {};
  for (const [key] of AWB_UPS_FIELDS) ups[key] = s.ups[key] ?? '';

  return {
    UserID: creds.userId,
    Password: creds.password,
    CustomerCode: creds.customerCode,
    CustomerRefNo: s.customerRefNo,
    OriginName: s.originName,
    DestinationName: s.destinationName,
    ShipperName: s.shipper.name,
    ShipperContact: s.shipper.contact || s.shipper.name,
    ShipperAdd1: s.shipper.address1,
    ShipperAdd2: s.shipper.address2,
    ShipperCity: s.shipper.city,
    ShipperState: s.shipper.state,
    ShipperPin: s.shipper.pincode,
    ShipperTelno: s.shipper.telephone || s.shipper.mobile,
    ShipperMobile: s.shipper.mobile || s.shipper.telephone,
    ShipperEmail: s.shipper.email,
    DocumentType: s.shipper.documentType,
    DocumentNumber: s.shipper.documentNo,
    ConsigneeName: s.consignee.name,
    ConsigneeContact: s.consignee.contact || s.consignee.name,
    ConsigneeAdd1: s.consignee.address1,
    ConsigneeAdd2: s.consignee.address2,
    ConsigneeCity: s.consignee.city,
    ConsigneeState: s.consignee.state,
    ConsigneePin: s.consignee.pincode,
    ConsigneeTelno: s.consignee.telephone || s.consignee.mobile,
    ConsigneeMobile: s.consignee.mobile || s.consignee.telephone,
    ConsigneeEmail: s.consignee.email,
    ConsigneeDocumentType: s.consignee.documentType,
    ConsigneeDocumentNumber: s.consignee.documentNo,
    Instruction: s.instruction,
    VendorName: s.vendorName,
    ServiceName: s.serviceName,
    ProductCode: s.productCode,
    Dox_Spx: s.doxSpx,
    Pieces: String(s.pieces.reduce((n, p) => n + pieceCount(p), 0)),
    Weight: totalWeightKg(s).toFixed(3),
    Content: s.content,
    Currency: s.currency,
    ShipmentValue: s.shipmentValue,
    CODAmount: money(s.codAmount),
    CSBType: s.csbType,
    TermofInvoice: s.termOfInvoice,
    InvoiceNo: s.invoiceNo,
    InvoiceDate: toXpresionDate(s.invoiceDate),
    CompanyCode: s.companyCode,
    IsCommercial: s.isCommercial ? 1 : 0,
    IsMedical: s.isMedical ? 1 : 0,
    OTP: s.otp,
    LSPType: s.lspType,
    RequiredPerforma: yn(s.requirePerforma),
    RequiredLable: yn(s.requireLabel),
    KYCDocumentType: s.kycDocumentType || s.shipper.documentType,
    KYCImage: images[0]?.base64 ?? '',
    ImageType: images[0]?.type ?? 'PDF',
    ExportReason: s.exportReason,
    KYCImage1: images[1]?.base64 ?? '',
    ImageType1: images[1]?.type ?? 'PDF',
    EAWBNO: s.eawbNo,
    EAWBDate: toXpresionDate(s.eawbDate),
    EAWBExpDate: toXpresionDate(s.eawbExpDate),
    Dimensions: s.pieces
      .flatMap((p) => Array.from({ length: pieceCount(p) }, () => p))
      .map((p) => ({
        ActualWeight: kg(p.weightKg),
        Vol_WeightL: kg(p.lengthCm),
        Vol_WeightW: kg(p.widthCm),
        Vol_WeightH: kg(p.heightCm),
      })),
    Performa: s.contents.map((c) => {
      const qty = Number(c.quantity) || 0;
      const rate = Number(c.rate) || 0;
      const amount = qty * rate;
      const igst = Number(c.igstPercent) || 0;
      return {
        BoxNo: `Box-${Number(c.box) || 1}`,
        Description: c.description,
        HSNCode: c.hsCode,
        Quantity: String(qty),
        Unit: c.unit || 'PCS',
        Rate: rate.toFixed(2),
        Amount: amount.toFixed(2),
        Weight: kg(c.weightKg),
        PerformaIGST: String(igst),
        PerformaIGSTAmount: ((amount * igst) / 100).toFixed(2),
      };
    }),
    additionalInfo: {
      discount: money(s.charges.discount),
      Freight_Charges: money(s.charges.freight),
      Insurance: money(s.charges.insurance),
      Other_charges: money(s.charges.other),
      SpecifyCharges: s.charges.specify,
    },
    Buyerdetails: {
      DestinationCode: s.destinationName,
      Name: buyer.name,
      Person: s.buyerType || 'Business',
      Address1: buyer.address1,
      Address2: buyer.address2,
      PinCode: buyer.pincode,
      City: buyer.city,
      State: buyer.state,
      Telephone: buyer.telephone || buyer.mobile,
      Mobile: buyer.mobile || buyer.telephone,
      Email: buyer.email,
      countryCode: s.destinationName,
      IECNo: buyer.iecNo,
    },
    ManifestGstDetails: {
      GST_Invoice: s.gst.gstInvoice || '0',
      LUTIGST: s.gst.lutIgst || 'N',
      TotalIGST: money(s.gst.totalIgst),
      BankADCode: s.gst.bankAdCode,
      BankAccount: s.gst.bankAccount,
      BankIFSC: s.gst.bankIfsc,
      LUTNumber: s.gst.lutNumber,
      ExchangeRate: money(s.gst.exchangeRate),
      Firm: s.gst.firm,
      NFEI: s.gst.nfei,
      PayofIGST: s.gst.payOfIgst,
      ECommerce: s.gst.eCommerce || '0',
      MEISScheme: s.gst.meisScheme || '0',
      Format: s.gst.format,
      IECNo: s.gst.iecNo,
      LUTIssueDate: toXpresionDate(s.gst.lutIssueDate),
      LUTTillDate: toXpresionDate(s.gst.lutTillDate),
    },
    fedexSpecial: fedex,
    upsSpecial: ups,
  };
}

/** The request as it may be shown or stored: no password, images as a size only. */
export function redactPayload(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...payload, Password: '********' };
  for (const key of ['KYCImage', 'KYCImage1']) {
    const v = payload[key];
    if (typeof v === 'string' && v.length > 0)
      out[key] = `<image, ${Math.round((v.length * 3) / 4 / 1024)} KB>`;
  }
  return out;
}

export interface ParsedAwbEntryResponse {
  ok: boolean;
  awbNo: string | null;
  forwardingNo: string | null;
  message: string | null;
  /** Base64 documents by our name, only the non-empty ones. */
  documents: {
    label?: string;
    performa?: string;
    boxLabel?: string;
    carrierLabel?: string;
  };
  /** The reply without the documents, for the record. */
  summary: Record<string, unknown>;
}

const DOC_FIELDS: Record<
  string,
  'label' | 'performa' | 'boxLabel' | 'carrierLabel'
> = {
  Pdfdownload: 'label',
  Performa: 'performa',
  BoxLabel: 'boxLabel',
  // ICL: the carrier's own label (FedEx, UPS…), besides its AWB print in Pdfdownload.
  PdfLabel: 'carrierLabel',
};

/**
 * Reads an Awbentry reply. Success is ResponseCode RT01 with an AWB number; anything else is a
 * refusal carrying the provider's own words. Throws when the body is not JSON at all, which the
 * caller records as an unknown outcome.
 */
export function parseAwbEntryResponse(body: string): ParsedAwbEntryResponse {
  const raw = JSON.parse(body) as unknown;
  const top = obj(Array.isArray(raw) ? raw[0] : raw);
  // ICL wraps the same fields in a "Response" object.
  const r =
    top.Response && typeof top.Response === 'object' ? obj(top.Response) : top;
  const text = (k: string) =>
    typeof r[k] === 'string' || typeof r[k] === 'number'
      ? String(r[k]).trim()
      : '';
  const documents: ParsedAwbEntryResponse['documents'] = {};
  const summary: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) {
    const doc = DOC_FIELDS[k];
    if (doc) {
      if (typeof v === 'string' && v.trim().length > 0)
        documents[doc] = v.trim();
      summary[k] =
        typeof v === 'string' && v.length > 0
          ? `<${Math.round((v.length * 3) / 4 / 1024)} KB>`
          : v;
    } else if (
      k === 'Label' &&
      typeof v === 'string' &&
      v.trim().length > 100
    ) {
      // Some accounts return the label here instead of in Pdfdownload.
      documents.label ??= v.trim();
      summary[k] = `<${Math.round((v.length * 3) / 4 / 1024)} KB>`;
    } else {
      summary[k] = v;
    }
  }
  const awbNo = text('AWBNo') || null;
  const ok =
    text('ResponseCode').toUpperCase() === 'RT01' &&
    /success/i.test(text('Status')) &&
    Boolean(awbNo);
  // The provider's own reasons ("Invalid User ID / Password", "Invalid HSN code in row 2") come in
  // an Error list; they are what staff need to see, ahead of the bare status codes.
  const reasons = (Array.isArray(r.Error) ? r.Error : [])
    .map((e: unknown) => {
      const d =
        e && typeof e === 'object'
          ? (e as Record<string, unknown>).Description
          : undefined;
      return typeof d === 'string' || typeof d === 'number'
        ? String(d).trim()
        : '';
    })
    .filter(Boolean);
  const message = ok
    ? null
    : r.RefNoExists === true || r.RefNoExists === 'true'
      ? 'The provider already has a booking with this reference no. Use a new one, or find that AWB on their portal.'
      : [
          ...reasons,
          text('APIError'),
          text('APIStatus'),
          // The bare "Fail · 1" says nothing once a reason is given.
          reasons.length ? '' : text('Status'),
          reasons.length
            ? ''
            : text('ErrorCode') !== '0'
              ? text('ErrorCode')
              : '',
        ]
          .filter(Boolean)
          .join(' · ') || 'The provider did not book it and gave no reason.';
  return {
    ok,
    awbNo: ok ? awbNo : null,
    forwardingNo: text('ForwardingNo') || null,
    message,
    documents,
    summary,
  };
}
