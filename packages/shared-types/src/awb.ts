/**
 * Booking an AWB with a reseller on the Xpresion platform (World First, Atlantic, United
 * Express: one API, one account each). The sheet is everything their Awbentry call takes, as
 * staff edit it; the server turns it into the request and adds the account's credentials.
 */

/** One party on the AWB: the shipper, the consignee, or the buyer when it is someone else. */
export interface AwbParty {
  name: string;
  contact: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  pincode: string;
  telephone: string;
  mobile: string;
  email: string;
  country: string;
  iecNo: string;
  /** The provider's own wording, e.g. "Aadhaar Number", "Pan Number". */
  documentType: string;
  documentNo: string;
}

/**
 * One dimensions row: `count` identical pieces, each `weightKg` and L x W x H cm. Sent as one
 * Dimensions entry per piece, as the API counts them.
 */
export interface AwbPiece {
  /** How many pieces this row stands for; "1" when not given. */
  count?: string;
  weightKg: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
}

/** One line of the proforma invoice. */
export interface AwbContentLine {
  /** Box number, "1" for Box-1. */
  box: string;
  description: string;
  hsCode: string;
  quantity: string;
  unit: string;
  /** Price of one unit, in the sheet's currency. */
  rate: string;
  weightKg: string;
  igstPercent: string;
}

export interface AwbCharges {
  discount: string;
  freight: string;
  insurance: string;
  other: string;
  specify: string;
}

/** Export and GST declarations for the manifest. Mostly the same on every AWB. */
export interface AwbGstDetails {
  gstInvoice: string;
  lutIgst: string;
  totalIgst: string;
  bankAdCode: string;
  bankAccount: string;
  bankIfsc: string;
  lutNumber: string;
  exchangeRate: string;
  firm: string;
  nfei: string;
  payOfIgst: string;
  eCommerce: string;
  meisScheme: string;
  format: string;
  iecNo: string;
  lutIssueDate: string;
  lutTillDate: string;
}

export interface AwbSheet {
  /** Which reseller account books it: an AwbProviderDto code. */
  providerCode: string;
  /** The order it is for; null for a shipment that is not an order here. */
  orderId: string | null;
  /** Our reference, sent as CustomerRefNo and echoed back. Unique per booking. */
  customerRefNo: string;
  /** The provider's origin code, e.g. "HYD". */
  originName: string;
  /** The destination country code, e.g. "US". */
  destinationName: string;
  shipper: AwbParty;
  consignee: AwbParty;
  /** Who the goods are sold to, when not the consignee. */
  buyerSameAsConsignee: boolean;
  buyer: AwbParty;
  /** "Business" or "Individual". */
  buyerType: string;
  instruction: string;
  /** The carrier behind the reseller, as the reseller names it, e.g. "UPS", "DHL". */
  vendorName: string;
  serviceName: string;
  productCode: string;
  doxSpx: "DOX" | "SPX";
  content: string;
  currency: string;
  shipmentValue: string;
  codAmount: string;
  csbType: string;
  termOfInvoice: string;
  invoiceNo: string;
  /** YYYY-MM-DD; sent as DD/MM/YYYY. */
  invoiceDate: string;
  companyCode: string;
  isCommercial: boolean;
  isMedical: boolean;
  otp: string;
  lspType: string;
  requirePerforma: boolean;
  requireLabel: boolean;
  kycDocumentType: string;
  /** Send the ID photos taken at pickup (first two) with the booking. */
  attachKycPhotos: boolean;
  /** ICL only: "B2B", "B2C" or "C2C", sent as Buisness_Type. */
  businessType?: string;
  /** ICL only: the shipper raises their own invoice, sent as Selfinvoice 1/0. */
  selfInvoice?: boolean;
  exportReason: string;
  eawbNo: string;
  eawbDate: string;
  eawbExpDate: string;
  pieces: AwbPiece[];
  contents: AwbContentLine[];
  charges: AwbCharges;
  gst: AwbGstDetails;
  /** FedEx-only options, keyed by the API's own field names (see AWB_FEDEX_FIELDS). */
  fedex: Record<string, string>;
  /** UPS-only options, keyed by the API's own field names (see AWB_UPS_FIELDS). */
  ups: Record<string, string>;
}

/** A reseller account staff can book with. `configured` is false until its login is set. */
export interface AwbProviderDto {
  code: string;
  name: string;
  configured: boolean;
  /** The account's login ID there (not secret: it is printed on the AWB). Null until set. */
  userId: string | null;
  /** Which flavour of the Awbentry API it speaks; ICL's differs in a few fields. */
  dialect: "XPRESION" | "ICL";
}

/** The exact request that would be sent, with the password hidden. Nothing is sent. */
export interface AwbPreviewDto {
  url: string;
  payload: Record<string, unknown>;
}

export type AwbBookingStatus = "SUCCESS" | "FAILED" | "UNKNOWN";

export interface AwbBookingDto {
  id: string;
  orderId: string | null;
  providerCode: string;
  providerName: string;
  customerRefNo: string;
  status: AwbBookingStatus;
  awbNo: string | null;
  forwardingNo: string | null;
  /** The provider's own message when it refused, or why we could not tell. */
  message: string | null;
  /** Documents the provider sent back, by name: "label", "performa", "boxLabel", "carrierLabel". */
  documents: string[];
  /** Whether the AWB was put on the order's shipment for tracking. */
  mappedToShipment: boolean;
  createdByName: string | null;
  createdAt: string; // ISO 8601
}

/** One address block on our printed AWB label. */
export interface AwbLabelParty {
  name: string;
  /** The person to ask for, when it differs from the name. */
  contact: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  pincode: string;
  /** Country code as booked, e.g. "US"; "IN" for the shipper. */
  country: string;
  phone: string;
}

/**
 * Everything our own NationWide-branded AWB label prints, taken from the booking as it was sent.
 * Only for a booking that got an AWB number.
 */
export interface AwbLabelDto {
  bookingId: string;
  awbNo: string;
  forwardingNo: string | null;
  /** The reseller it was booked through, e.g. "World First". */
  providerName: string;
  /** The carrier behind it, e.g. "UPS", and its service. */
  vendorName: string;
  serviceName: string;
  customerRefNo: string;
  origin: string;
  destination: string;
  pieces: number;
  /** Total actual weight in kg as booked, e.g. "5.000". */
  weightKg: string;
  doxSpx: string;
  content: string;
  bookedAt: string; // ISO 8601
  shipper: AwbLabelParty;
  consignee: AwbLabelParty;
}

/** FedEx options: [API field, label]. "bso." fields go in the bsobroker block. */
export const AWB_FEDEX_FIELDS: [string, string][] = [
  ["chkDangerousgd", "Dangerous goods (1 = yes)"],
  ["Dangergd", "Dangerous goods details"],
  ["chkDryIce", "Dry ice (1 = yes)"],
  ["Totalwt", "Dry ice total weight"],
  ["chkSatdelv", "Saturday delivery (1 = yes)"],
  ["satddil", "Saturday delivery details"],
  ["chkAlcohol", "Alcohol (1 = yes)"],
  ["AlcoholPck", "Alcohol packages"],
  ["AlcoholCnt", "Alcohol count"],
  ["FdxBillShipmentTo", "Bill shipment to"],
  ["ShipmentChargesAccountNo", "Shipment charges account no."],
  ["fdxPaidBy", "Duties paid by"],
  ["DutiesPaymentAccountNo", "Duties payment account no."],
  ["bso.chkBSOBroker", "Broker select option (1 = yes)"],
  ["bso.bsobrokername", "Broker name"],
  ["bso.bsocontactname", "Broker contact"],
  ["bso.country_code", "Broker country code"],
  ["bso.bso_address1", "Broker address"],
  ["bso.bso_statecode", "Broker state code"],
  ["bso.bso_city", "Broker city"],
  ["bso.bso_postalcode", "Broker postal code"],
  ["bso.bso_phoneno", "Broker phone"],
];

/** UPS options: [API field, label]. */
export const AWB_UPS_FIELDS: [string, string][] = [
  ["chkInsuCvrg", "Insurance cover (1 = yes)"],
  ["Insurance_value", "Insurance value"],
  ["UPSBillShipmentTo", "Bill shipment to"],
  ["UPSShipmentChargesAccountNo", "Shipment charges account no."],
  ["UPSPostalCode", "Account postal code"],
  ["UPSCountryCode", "Account country code"],
];

/** Document types as the Xpresion API spells them. */
export const AWB_DOCUMENT_TYPES = [
  "Aadhaar Number",
  "PERFORMA Invoice",
  "Pan Number",
  "GSTIN (Normal)",
  "Passport Number",
  "TAN Number",
  "VAT",
  "Voter ID",
] as const;

/**
 * The providers' own lists, copied from their AWB entry screens (World First, Atlantic, ICL all
 * run Xpresion), so a booking never carries a value their system does not offer. Terms of invoice
 * are sent as the code and shown with the full name, as their screen does.
 */
export const AWB_TERMS_OF_INVOICE: [string, string][] = [
  ["CFR", "Cost and Freight (CFR)"],
  ["CIF", "Cost, Insurance and Freight (CIF)"],
  ["CIP", "Carriage and Insurance Paid (CIP)"],
  ["CPT", "Carriage Paid To (CPT)"],
  ["DAF", "Delivered At Frontier (DAF)"],
  ["DAP", "Delivered at Place (DAP)"],
  ["DAT", "Delivered at Terminal (DAT)"],
  ["DDP", "Delivery Duty Paid (DDP)"],
  ["DDU", "Delivery Duty Unpaid (DDU)"],
  ["DEQ", "Delivered Ex Quay (DEQ)"],
  ["DES", "Delivered Ex Ship (DES)"],
  ["EXW", "Ex Works (EXW)"],
  ["FAS", "Free Along Side (FAS)"],
  ["FCA", "Free Carrier (FCA)"],
  ["FOB", "Free On Board (FOB)"],
  ["UNK", "Unknown (UNK)"],
];

export const AWB_CSB_TYPES = [
  "CSB 4",
  "CSB 5",
  "CSB 3",
  "COMMERCIAL",
  "ECM DOX",
  "ECM SPX",
  "CBE XII",
  "CBE XIII",
] as const;

/**
 * Export reasons exactly as the providers spell them, "COMMERICAL" included: their system may
 * match the text, so it is not corrected here.
 */
export const AWB_EXPORT_REASONS = [
  "BUYER (IF OTHER THAN CONSIGNEE)",
  "FREE SAMPLE OF NO COMMERICAL VALUE",
  "FREE TRADE SAMPLE",
  "GIFT",
  "PERSONAL",
  "SALE",
  "UNSOLICITED GIFT - NOT FOR SALE",
] as const;

export const AWB_UNITS = ["PCS", "NOS", "KGS", "SET", "PAIR", "DOZ", "BOX", "LTR", "MTR"] as const;
export const AWB_FORMATS = ["C2C", "B2C", "B2B", "CSB4", "CSB5"] as const;
export const AWB_BUSINESS_TYPES = ["B2C", "B2B", "C2C"] as const;

/** An empty party, for a blank sheet. */
export function emptyAwbParty(): AwbParty {
  return {
    name: "",
    contact: "",
    address1: "",
    address2: "",
    city: "",
    state: "",
    pincode: "",
    telephone: "",
    mobile: "",
    email: "",
    country: "",
    iecNo: "",
    documentType: "",
    documentNo: "",
  };
}
