import { BadRequestException } from '@nestjs/common';
import type { AwbSheet } from '@nationwide/shared-types';
import {
  buildAwbEntryPayload,
  missingAwbFields,
  parseAwbEntryResponse,
  parseAwbSheet,
  redactPayload,
  toXpresionDate,
} from './xpresion-payload';

/** The sample request from the providers' document, as a sheet. */
function sampleSheet(): AwbSheet {
  return parseAwbSheet({
    providerCode: 'unitedexpress',
    orderId: null,
    customerRefNo: '3288898',
    originName: 'AMD',
    destinationName: 'US',
    shipper: {
      name: 'JENI POLYCHEM INDUSTRIES',
      contact: 'RACHIT SHAH',
      address1: 'OFFICE NO. 7, AVON APARTMENT',
      address2: 'SHIVAJI ROAD,',
      city: 'MUMBAI',
      state: 'MAHARASHTRA',
      pincode: '400067',
      telephone: '9818771229',
      mobile: '9818771229',
      email: 'jitesh_s@xpresion.in',
      documentType: 'Aadhaar Number',
      documentNo: '123456789012',
    },
    consignee: {
      name: 'VIKAS SHETH',
      contact: 'VIKAS SHETH',
      address1: '39 WEST 39 WEST 39 WEST 39 WES',
      address2: '39 STREET',
      city: 'NEW YORK',
      state: 'NY',
      pincode: '10018',
      telephone: '1646627652',
      mobile: '1646627652',
      email: 'test@test.com',
      documentType: 'Pan Number',
      documentNo: '1234567890',
    },
    buyerSameAsConsignee: false,
    buyer: {
      name: 'Anurag',
      address1: '339 west',
      address2: '38 street',
      pincode: '11001',
      city: 'NY',
      state: 'NY',
      telephone: '9820192052',
      mobile: '9820192052',
    },
    buyerType: 'Business',
    instruction: 'Testing',
    vendorName: 'BS',
    serviceName: 'SELF',
    productCode: 'SPX',
    doxSpx: 'SPX',
    content: 'HONDA SCOTTY 125 CC,',
    currency: 'INR',
    shipmentValue: '533',
    codAmount: '0',
    csbType: 'COMMERCIAL',
    termOfInvoice: 'CIF',
    invoiceNo: 'test1903',
    invoiceDate: '2026-02-01',
    companyCode: 'BS',
    isCommercial: false,
    isMedical: false,
    otp: '123456',
    lspType: 'I',
    requirePerforma: true,
    requireLabel: true,
    kycDocumentType: 'Aadhaar Number',
    exportReason: 'FREE SAMPLE OF NO COMMERICAL VALUE',
    eawbNo: 'testeawb123',
    eawbDate: '02/01/2026',
    eawbExpDate: '12/01/2026',
    pieces: [{ weightKg: '1', lengthCm: '10', widthCm: '10', heightCm: '10' }],
    contents: [
      {
        box: '1',
        description: 'HONDA SCOTTY 125 CC',
        hsCode: '123456',
        quantity: '1',
        unit: 'PCS',
        rate: '1',
        weightKg: '1',
        igstPercent: '0',
      },
    ],
    charges: {
      discount: '10',
      freight: '200',
      insurance: '100',
      other: '230',
      specify: '210',
    },
    gst: {
      gstInvoice: '0',
      lutIgst: 'N',
      totalIgst: '0',
      bankAdCode: '5410122',
      bankAccount: '5410Bank',
      bankIfsc: '5410IFSC',
      lutNumber: '54104325LUT',
      exchangeRate: '0',
      firm: 'NG',
      nfei: '1',
      payOfIgst: '100',
      eCommerce: '0',
      meisScheme: '0',
      format: 'C2C',
      iecNo: '5410123451',
    },
    fedex: {},
    ups: {},
  });
}

const creds = { userId: 'Xyz', password: 'Xyz@123', customerCode: 'xyz123' };

describe('Xpresion Awbentry payload', () => {
  it('matches the providers’ documented sample field for field', () => {
    const p = buildAwbEntryPayload(sampleSheet(), creds);
    expect(p).toMatchObject({
      UserID: 'Xyz',
      Password: 'Xyz@123',
      CustomerCode: 'xyz123',
      CustomerRefNo: '3288898',
      OriginName: 'AMD',
      DestinationName: 'US',
      ShipperName: 'JENI POLYCHEM INDUSTRIES',
      ShipperContact: 'RACHIT SHAH',
      ShipperPin: '400067',
      DocumentType: 'Aadhaar Number',
      DocumentNumber: '123456789012',
      ConsigneeName: 'VIKAS SHETH',
      ConsigneeState: 'NY',
      ConsigneeDocumentType: 'Pan Number',
      Instruction: 'Testing',
      VendorName: 'BS',
      ServiceName: 'SELF',
      ProductCode: 'SPX',
      Dox_Spx: 'SPX',
      Pieces: '1',
      Weight: '1.000',
      Content: 'HONDA SCOTTY 125 CC,',
      Currency: 'INR',
      ShipmentValue: '533',
      CODAmount: '0.00',
      CSBType: 'COMMERCIAL',
      TermofInvoice: 'CIF',
      InvoiceNo: 'test1903',
      InvoiceDate: '01/02/2026',
      CompanyCode: 'BS',
      IsCommercial: 0,
      IsMedical: 0,
      OTP: '123456',
      LSPType: 'I',
      RequiredPerforma: 'y',
      RequiredLable: 'y',
      KYCDocumentType: 'Aadhaar Number',
      KYCImage: '',
      ImageType: 'PDF',
      ExportReason: 'FREE SAMPLE OF NO COMMERICAL VALUE',
      EAWBNO: 'testeawb123',
      EAWBDate: '02/01/2026',
      EAWBExpDate: '12/01/2026',
      Dimensions: [
        {
          ActualWeight: '1.000',
          Vol_WeightL: '10.000',
          Vol_WeightW: '10.000',
          Vol_WeightH: '10.000',
        },
      ],
      Performa: [
        {
          BoxNo: 'Box-1',
          Description: 'HONDA SCOTTY 125 CC',
          HSNCode: '123456',
          Quantity: '1',
          Unit: 'PCS',
          Rate: '1.00',
          Amount: '1.00',
          Weight: '1.000',
          PerformaIGST: '0',
          PerformaIGSTAmount: '0.00',
        },
      ],
      additionalInfo: {
        discount: '10.00',
        Freight_Charges: '200.00',
        Insurance: '100.00',
        Other_charges: '230.00',
        SpecifyCharges: '210',
      },
      Buyerdetails: {
        DestinationCode: 'US',
        Name: 'Anurag',
        Person: 'Business',
        PinCode: '11001',
        countryCode: 'US',
      },
      ManifestGstDetails: {
        GST_Invoice: '0',
        LUTIGST: 'N',
        TotalIGST: '0.00',
        BankADCode: '5410122',
        LUTNumber: '54104325LUT',
        ExchangeRate: '0.00',
        Firm: 'NG',
        NFEI: '1',
        PayofIGST: '100',
        Format: 'C2C',
        IECNo: '5410123451',
      },
    });
  });

  it('sends the FedEx and UPS blocks in the documented shape, with their "0" defaults', () => {
    const p = buildAwbEntryPayload(sampleSheet(), creds);
    expect(p.fedexSpecial).toMatchObject({
      chkSatdelv: '0',
      chkAlcohol: '0',
      bsobroker: { chkBSOBroker: '0', bso_city: '' },
    });
    expect(p.upsSpecial).toEqual({
      chkInsuCvrg: '',
      Insurance_value: '',
      UPSBillShipmentTo: '',
      UPSShipmentChargesAccountNo: '',
      UPSPostalCode: '',
      UPSCountryCode: '',
    });
  });

  it('uses the consignee as buyer when they are the same', () => {
    const p = buildAwbEntryPayload(
      { ...sampleSheet(), buyerSameAsConsignee: true },
      creds,
    );
    expect(p.Buyerdetails).toMatchObject({
      Name: 'VIKAS SHETH',
      PinCode: '10018',
    });
  });

  it('adds up boxes and works out line amounts and IGST', () => {
    const sheet = sampleSheet();
    sheet.pieces = [
      { weightKg: '28.6', lengthCm: '56', widthCm: '50', heightCm: '50' },
      { weightKg: '17.8', lengthCm: '48', widthCm: '44', heightCm: '32' },
    ];
    sheet.contents = [
      {
        box: '2',
        description: 'Pickles',
        hsCode: '2001',
        quantity: '6',
        unit: '',
        rate: '250',
        weightKg: '',
        igstPercent: '18',
      },
    ];
    const p = buildAwbEntryPayload(sheet, creds);
    expect(p.Pieces).toBe('2');
    expect(p.Weight).toBe('46.400');
    expect(p.Performa).toEqual([
      expect.objectContaining({
        BoxNo: 'Box-2',
        Unit: 'PCS',
        Amount: '1500.00',
        PerformaIGST: '18',
        PerformaIGSTAmount: '270.00',
      }),
    ]);
  });

  it('sends a row of identical pieces as one Dimensions entry per piece', () => {
    const sheet = sampleSheet();
    sheet.pieces = [
      {
        count: '3',
        weightKg: '2',
        lengthCm: '20',
        widthCm: '20',
        heightCm: '20',
      },
      { weightKg: '5', lengthCm: '', widthCm: '', heightCm: '' },
    ];
    const p = buildAwbEntryPayload(sheet, creds);
    expect(p.Pieces).toBe('4');
    expect(p.Weight).toBe('11.000');
    expect(p.Dimensions).toHaveLength(4);
  });

  it('attaches the ID images', () => {
    const p = buildAwbEntryPayload(sampleSheet(), creds, [
      { base64: 'QUJD', type: 'JPG' },
    ]);
    expect(p).toMatchObject({
      KYCImage: 'QUJD',
      ImageType: 'JPG',
      KYCImage1: '',
      ImageType1: 'PDF',
    });
  });

  it('never shows the password or image data once redacted', () => {
    const p = redactPayload(
      buildAwbEntryPayload(sampleSheet(), creds, [
        { base64: 'A'.repeat(4096), type: 'JPG' },
      ]),
    );
    expect(p.Password).toBe('********');
    expect(p.KYCImage).toBe('<image, 3 KB>');
  });

  it('converts date fields', () => {
    expect(toXpresionDate('2026-11-25')).toBe('25/11/2026');
    expect(toXpresionDate('25/11/2026')).toBe('25/11/2026');
  });
});

describe('AWB sheet checks', () => {
  it('rejects non-text values and oversized input', () => {
    expect(() => parseAwbSheet({ customerRefNo: { $gt: '' } })).toThrow(
      BadRequestException,
    );
    expect(() => parseAwbSheet({ instruction: 'x'.repeat(501) })).toThrow(
      BadRequestException,
    );
    expect(() => parseAwbSheet({ pieces: 'lots' })).toThrow(
      BadRequestException,
    );
  });

  it('drops FedEx fields the API does not have', () => {
    expect(
      parseAwbSheet({ fedex: { chkDryIce: '1', evil: 'x' } }).fedex,
    ).not.toHaveProperty('evil');
  });

  it('lists what is missing', () => {
    expect(missingAwbFields(sampleSheet())).toEqual([]);
    const sheet = {
      ...sampleSheet(),
      vendorName: '',
      pieces: [{ weightKg: '0', lengthCm: '', widthCm: '', heightCm: '' }],
    };
    expect(missingAwbFields(sheet)).toEqual([
      'Vendor',
      'A weight for every box',
    ]);
  });
});

describe('Awbentry reply', () => {
  const success = JSON.stringify({
    ResponseCode: 'RT01',
    Status: 'Success',
    ErrorCode: '0',
    APIStatus: '',
    APIError: '',
    AWBNo: '300002298',
    RefNo: '3288898',
    ForwardingNo: '',
    Pdfdownload: Buffer.from('%PDF-label').toString('base64'),
    BoxLabel: '',
    Label: '',
    Performa: Buffer.from('%PDF-performa').toString('base64'),
    AuxLbl: '',
    LabelFileType: '',
    boxlbl: 'true',
  });

  it('reads a successful booking and its documents', () => {
    const r = parseAwbEntryResponse(success);
    expect(r).toMatchObject({ ok: true, awbNo: '300002298', message: null });
    expect(Buffer.from(r.documents.label!, 'base64').toString()).toBe(
      '%PDF-label',
    );
    expect(r.documents).not.toHaveProperty('boxLabel');
    expect(String(r.summary.Pdfdownload)).toMatch(/KB>$/);
  });

  it('reads a refusal with the provider’s reason', () => {
    const r = parseAwbEntryResponse(
      JSON.stringify({
        ResponseCode: 'RT02',
        Status: 'Failed',
        ErrorCode: '101',
        APIError: 'Invalid Destination',
        AWBNo: '',
      }),
    );
    expect(r).toMatchObject({ ok: false, awbNo: null });
    expect(r.message).toContain('Invalid Destination');
  });

  it('throws on a reply that is not JSON', () => {
    expect(() => parseAwbEntryResponse('<html>Server Error</html>')).toThrow();
  });
});

describe('ICL dialect', () => {
  it('uses ICL’s own keys from their request sample', () => {
    const p = buildAwbEntryPayload(
      {
        ...sampleSheet(),
        csbType: 'CSB 4',
        businessType: 'B2B',
        selfInvoice: true,
      },
      { userId: 'TEST1', password: 'test', customerCode: 'TEST' },
      [],
      'ICL',
    );
    expect(p).toMatchObject({
      UserId: 'TEST1',
      Password: 'test',
      CustomerCode: 'TEST',
      CSBType: 'CSB4',
      Buisness_Type: 'B2B',
      Selfinvoice: 1,
    });
    expect(p).not.toHaveProperty('UserID');
    // Everything else is the shared Awbentry request.
    expect(p).toMatchObject({
      CustomerRefNo: '3288898',
      Dox_Spx: 'SPX',
      RequiredLable: 'y',
    });
  });

  it('defaults the business type to B2C and self invoice to 0', () => {
    const p = buildAwbEntryPayload(
      sampleSheet(),
      { userId: 'U', password: 'P', customerCode: 'C' },
      [],
      'ICL',
    );
    expect(p).toMatchObject({ Buisness_Type: 'B2C', Selfinvoice: 0 });
  });

  it('reads ICL’s wrapped reply with both PDFs', () => {
    const r = parseAwbEntryResponse(
      JSON.stringify({
        Response: {
          ResponseCode: 'RT01',
          Status: 'Success',
          ErrorCode: '0',
          APIStatus: '',
          APIError: '',
          AWBNo: '6000005372',
          RefNo: '400065',
          ForwardingNo: '',
          Pdfdownload: Buffer.from('%PDF-awb').toString('base64'),
          BoxLabel: '',
          Label: '',
          Performa: '',
          boxlbl: false,
          isoda: false,
          RefNoExists: false,
          PdfLabel: Buffer.from('%PDF-fedex').toString('base64'),
          BSShipping_APIName: 'FEDEX_REST',
        },
      }),
    );
    expect(r).toMatchObject({ ok: true, awbNo: '6000005372' });
    expect(Object.keys(r.documents).sort()).toEqual(['carrierLabel', 'label']);
    expect(r.summary.BSShipping_APIName).toBe('FEDEX_REST');
  });

  it('explains a reused reference number', () => {
    const r = parseAwbEntryResponse(
      JSON.stringify({
        Response: {
          ResponseCode: 'RT02',
          Status: 'Failed',
          AWBNo: '',
          RefNoExists: true,
        },
      }),
    );
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/already has a booking with this reference/);
  });
});

describe('a refused booking says why', () => {
  it("shows the provider's own reason instead of the bare status codes", () => {
    const r = parseAwbEntryResponse(
      JSON.stringify({
        ResponseCode: 'TD01',
        Status: 'Fail',
        ErrorCode: '1',
        APIError: '',
        Error: [{ Description: 'Invalid User ID / Password' }],
      }),
    );
    expect(r.ok).toBe(false);
    expect(r.message).toBe('Invalid User ID / Password');
  });

  it('lists every reason, e.g. a bad item line', () => {
    const r = parseAwbEntryResponse(
      JSON.stringify({
        ResponseCode: 'TD01',
        Status: 'Fail',
        ErrorCode: '1',
        Error: [
          { Description: 'Invalid HSN Code in Performa row 1' },
          { Description: 'Weight is required' },
        ],
      }),
    );
    expect(r.message).toBe(
      'Invalid HSN Code in Performa row 1 · Weight is required',
    );
  });
});
