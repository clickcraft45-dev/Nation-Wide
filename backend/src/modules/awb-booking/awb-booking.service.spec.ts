import { BadRequestException, ConflictException } from '@nestjs/common';
import { AwbBookingService } from './awb-booking.service';
import { postJson } from './post-json';

// The network call is replaced for every test: nothing here can reach a real provider.
jest.mock('./post-json', () => ({ postJson: jest.fn() }));
const mockedPost = postJson as jest.MockedFunction<typeof postJson>;

const ORDER_ID = '11111111-1111-1111-1111-111111111111';

function sheet(over: Record<string, unknown> = {}) {
  return {
    providerCode: 'UNITEDEXPRESS',
    orderId: ORDER_ID,
    customerRefNo: 'NW-ABC123',
    originName: 'HYD',
    destinationName: 'CA',
    shipper: {
      name: 'Latha Reddy',
      address1: '12-8-334',
      city: 'Secunderabad',
      pincode: '500017',
      mobile: '9849012345',
    },
    consignee: {
      name: 'Ravi Kumar',
      address1: '88 Bloor St',
      city: 'Toronto',
      pincode: 'M4W 3L4',
      telephone: '4165550134',
    },
    vendorName: 'UPS',
    serviceName: 'UPS SAVER',
    productCode: 'SPX',
    doxSpx: 'SPX',
    content: 'PICKLES',
    shipmentValue: '1500',
    pieces: [{ weightKg: '5', lengthCm: '30', widthCm: '30', heightCm: '30' }],
    contents: [
      { box: '1', description: 'Pickles', quantity: '6', rate: '250' },
    ],
    ...over,
  };
}

function setup(env: Record<string, string> = {}) {
  const prisma = {
    order: { findUnique: jest.fn().mockResolvedValue({ id: ORDER_ID }) },
    awbBooking: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest
        .fn()
        .mockImplementation(({ data }) =>
          Promise.resolve({ id: 'b1', ...data }),
        ),
      update: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockImplementation(() =>
        Promise.resolve({
          id: 'b1',
          orderId: ORDER_ID,
          providerCode: 'UNITEDEXPRESS',
          customerRefNo: 'NW-ABC123',
          status: 'SUCCESS',
          awbNo: '300002298',
          forwardingNo: null,
          message: null,
          mappedToShipment: true,
          createdByName: 'Admin',
          createdAt: new Date(),
        }),
      ),
    },
    adminUser: {
      findUnique: jest.fn().mockResolvedValue({ name: 'Admin', email: 'a@x' }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    shippingProvider: {
      findUnique: jest.fn().mockResolvedValue({ id: 'sp1', code: 'UEX' }),
    },
    shipment: {
      findFirst: jest
        .fn()
        .mockResolvedValue({ internalTrackingNumber: 'NW-ABC123' }),
    },
    pickupRequest: { findFirst: jest.fn().mockResolvedValue(null) },
    pickupPhoto: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest
      .fn()
      .mockResolvedValue([
        { id: 'b1', label: true, performa: true, box_label: false },
      ]),
  };
  const config = { get: jest.fn((k: string) => env[k]) };
  const shipments = {
    mapExternalTrackingNumber: jest.fn().mockResolvedValue({}),
  };
  const invoices = { sendAfterAwbMapped: jest.fn().mockResolvedValue({}) };
  const storage = { isConfigured: false, get: jest.fn() };
  const service = new AwbBookingService(
    prisma as never,
    config as never,
    storage as never,
    shipments as never,
    invoices as never,
  );
  return { service, prisma, shipments, invoices };
}

const CONFIGURED = {
  AWB_UNITEDEXPRESS_USER_ID: 'TESTUSER',
  AWB_UNITEDEXPRESS_PASSWORD: 'test-password',
  AWB_UNITEDEXPRESS_SHIPPING_PROVIDER_CODE: 'UEX',
};

const OK_REPLY = JSON.stringify({
  ResponseCode: 'RT01',
  Status: 'Success',
  ErrorCode: '0',
  AWBNo: '300002298',
  RefNo: 'NW-ABC123',
  Pdfdownload: Buffer.from('%PDF').toString('base64'),
  Performa: '',
});

beforeEach(() => mockedPost.mockReset());

describe('AwbBookingService', () => {
  it('lists every provider and whether its login is set', () => {
    const { service } = setup(CONFIGURED);
    expect(service.providers()).toEqual([
      {
        code: 'WORLDFIRST',
        name: 'World First',
        configured: false,
        userId: null,
        dialect: 'XPRESION',
      },
      {
        code: 'ATLANTIC',
        name: 'Atlantic',
        configured: false,
        userId: null,
        dialect: 'XPRESION',
      },
      {
        code: 'UNITEDEXPRESS',
        name: 'United Express',
        configured: true,
        userId: 'TESTUSER',
        dialect: 'XPRESION',
      },
      {
        code: 'ICL',
        name: 'ICL',
        configured: false,
        userId: null,
        dialect: 'ICL',
      },
    ]);
  });

  it('books ICL in its own dialect and keeps the carrier label', async () => {
    const { service, prisma, shipments } = setup({
      AWB_ICL_USER_ID: 'TEST1',
      AWB_ICL_PASSWORD: 'test',
      AWB_ICL_CUSTOMER_CODE: 'TEST',
      AWB_ICL_URL:
        'https://uatcloud.iclinternational.in/api/v1/Awbentry/Awbentry',
    });
    mockedPost.mockResolvedValue({
      status: 200,
      body: JSON.stringify({
        Response: {
          ResponseCode: 'RT01',
          Status: 'Success',
          ErrorCode: '0',
          AWBNo: '6000005372',
          RefNo: 'NW-ABC123',
          Pdfdownload: Buffer.from('%PDF-awb').toString('base64'),
          PdfLabel: Buffer.from('%PDF-fedex').toString('base64'),
          RefNoExists: false,
          BSShipping_APIName: 'FEDEX_REST',
        },
      }),
    });
    await service.book(
      sheet({
        providerCode: 'ICL',
        csbType: 'CSB 4',
        businessType: 'b2b',
        selfInvoice: true,
      }),
      'admin1',
    );

    const [url, payload] = mockedPost.mock.calls[0];
    expect(url).toBe(
      'https://uatcloud.iclinternational.in/api/v1/Awbentry/Awbentry',
    );
    expect(payload).toMatchObject({
      UserId: 'TEST1',
      CustomerCode: 'TEST',
      CSBType: 'CSB4',
      Buisness_Type: 'B2B',
      Selfinvoice: 1,
    });
    expect(payload).not.toHaveProperty('UserID');

    const saved = prisma.awbBooking.create.mock.calls[0][0].data;
    expect(saved).toMatchObject({
      status: 'SUCCESS',
      awbNo: '6000005372',
      providerCode: 'ICL',
    });
    expect(Buffer.from(saved.carrierLabelPdf).toString()).toBe('%PDF-fedex');
    // ICL AWBs track under the existing ICL provider without any extra setting.
    expect(prisma.shippingProvider.findUnique).toHaveBeenCalledWith({
      where: { code: 'ICL' },
    });
    expect(shipments.mapExternalTrackingNumber).toHaveBeenCalled();
  });

  it('previews without sending and without the password', () => {
    const { service } = setup(CONFIGURED);
    const preview = service.preview(sheet());
    expect(mockedPost).not.toHaveBeenCalled();
    expect(preview.url).toBe(
      'https://go.unitedexpress.in/api/v1/Awbentry/Awbentry',
    );
    expect(preview.payload).toMatchObject({
      UserID: 'TESTUSER',
      Password: '********',
      CustomerCode: 'TESTUSER',
    });
    expect(JSON.stringify(preview)).not.toContain('test-password');
  });

  it('refuses to book with an account that has no login', async () => {
    const { service } = setup();
    await expect(service.book(sheet(), 'admin1')).rejects.toThrow(
      BadRequestException,
    );
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('refuses an incomplete sheet before sending', async () => {
    const { service } = setup(CONFIGURED);
    await expect(
      service.book(sheet({ vendorName: '' }), 'admin1'),
    ).rejects.toThrow(/Vendor/);
    expect(mockedPost).not.toHaveBeenCalled();
  });

  it('books, keeps the documents, stores no password and maps the AWB onto the order', async () => {
    const { service, prisma, shipments, invoices } = setup(CONFIGURED);
    mockedPost.mockResolvedValue({ status: 200, body: OK_REPLY });
    const result = await service.book(sheet(), 'admin1');

    expect(mockedPost).toHaveBeenCalledTimes(1);
    const [url, payload] = mockedPost.mock.calls[0];
    expect(url).toBe('https://go.unitedexpress.in/api/v1/Awbentry/Awbentry');
    expect(payload).toMatchObject({
      UserID: 'TESTUSER',
      Password: 'test-password',
      CustomerRefNo: 'NW-ABC123',
    });

    const saved = prisma.awbBooking.create.mock.calls[0][0].data;
    expect(saved).toMatchObject({
      status: 'SUCCESS',
      awbNo: '300002298',
      providerCode: 'UNITEDEXPRESS',
    });
    expect(JSON.stringify(saved.request)).not.toContain('test-password');
    expect(saved.labelPdf).toBeInstanceOf(Uint8Array);
    expect(saved.performaPdf).toBeNull();

    expect(shipments.mapExternalTrackingNumber).toHaveBeenCalledWith(
      'NW-ABC123',
      'sp1',
      '300002298',
      'admin1',
    );
    expect(invoices.sendAfterAwbMapped).toHaveBeenCalled();
    expect(result).toMatchObject({
      status: 'SUCCESS',
      awbNo: '300002298',
      documents: ['label', 'performa'],
    });
  });

  it('records a refusal with the provider’s reason and maps nothing', async () => {
    const { service, prisma, shipments } = setup(CONFIGURED);
    mockedPost.mockResolvedValue({
      status: 200,
      body: JSON.stringify({
        ResponseCode: 'RT02',
        Status: 'Failed',
        APIError: 'Invalid Destination',
        AWBNo: '',
      }),
    });
    await service.book(sheet(), 'admin1');
    expect(prisma.awbBooking.create.mock.calls[0][0].data).toMatchObject({
      status: 'FAILED',
      message: expect.stringContaining('Invalid Destination'),
    });
    expect(shipments.mapExternalTrackingNumber).not.toHaveBeenCalled();
  });

  it('treats a timeout as unknown, since the AWB may exist', async () => {
    const { service, prisma } = setup(CONFIGURED);
    mockedPost.mockRejectedValue(new Error('Request timed out'));
    await service.book(sheet(), 'admin1');
    expect(prisma.awbBooking.create.mock.calls[0][0].data).toMatchObject({
      status: 'UNKNOWN',
    });
  });

  it('treats an unreachable host as failed: nothing was sent', async () => {
    const { service, prisma } = setup(CONFIGURED);
    mockedPost.mockRejectedValue(
      Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }),
    );
    await service.book(sheet(), 'admin1');
    expect(prisma.awbBooking.create.mock.calls[0][0].data).toMatchObject({
      status: 'FAILED',
    });
  });

  it('will not book the same reference twice unless told to', async () => {
    const { service, prisma } = setup(CONFIGURED);
    prisma.awbBooking.findFirst.mockResolvedValue({
      status: 'SUCCESS',
      awbNo: '300002298',
    });
    await expect(service.book(sheet(), 'admin1')).rejects.toThrow(
      ConflictException,
    );
    expect(mockedPost).not.toHaveBeenCalled();

    mockedPost.mockResolvedValue({ status: 200, body: OK_REPLY });
    await service.book(sheet(), 'admin1', true);
    expect(mockedPost).toHaveBeenCalledTimes(1);
  });

  it('will not send a second request while the first is out', async () => {
    const { service } = setup(CONFIGURED);
    let release: (v: { status: number; body: string }) => void = () =>
      undefined;
    mockedPost.mockImplementation(() => new Promise((r) => (release = r)));
    const first = service.book(sheet(), 'admin1');
    await new Promise((r) => setImmediate(r));
    await expect(service.book(sheet(), 'admin1')).rejects.toThrow(
      /already being sent/,
    );
    release({ status: 200, body: OK_REPLY });
    await first;
  });

  it('creates the tracking provider the first time, so the AWB still lands on the order', async () => {
    const { service, prisma, shipments } = setup({
      ...CONFIGURED,
      AWB_UNITEDEXPRESS_SHIPPING_PROVIDER_CODE: '',
    });
    prisma.shippingProvider.findUnique.mockResolvedValue(null);
    (prisma.shippingProvider as unknown as { create: jest.Mock }).create = jest
      .fn()
      .mockResolvedValue({ id: 'sp-new', code: 'UNITEDEXPRESS' });
    mockedPost.mockResolvedValue({ status: 200, body: OK_REPLY });
    await service.book(sheet(), 'admin1');
    expect(
      (prisma.shippingProvider as unknown as { create: jest.Mock }).create,
    ).toHaveBeenCalledWith({
      data: {
        // The row staff already map United Express AWBs under.
        code: 'UNITED',
        name: 'United Express',
        // Tracked live through United Express's own Tracking API.
        adapterClass: 'XpresionShippingProviderAdapter:UNITEDEXPRESS',
      },
    });
    expect(shipments.mapExternalTrackingNumber).toHaveBeenCalledWith(
      'NW-ABC123',
      'sp-new',
      '300002298',
      'admin1',
    );
  });

  it('switches a hand-made placeholder row to live tracking instead of making another', async () => {
    const { service, prisma } = setup({
      ...CONFIGURED,
      AWB_UNITEDEXPRESS_SHIPPING_PROVIDER_CODE: '',
    });
    prisma.shippingProvider.findUnique.mockResolvedValue({
      id: 'sp-united',
      code: 'UNITED',
      adapterClass: 'ManualAdapter',
    });
    const update = jest
      .fn()
      .mockResolvedValue({ id: 'sp-united', code: 'UNITED' });
    (prisma.shippingProvider as unknown as { update: jest.Mock }).update =
      update;
    const create = jest.fn();
    (prisma.shippingProvider as unknown as { create: jest.Mock }).create =
      create;
    mockedPost.mockResolvedValue({ status: 200, body: OK_REPLY });

    await service.book(sheet(), 'admin1');

    expect(update).toHaveBeenCalledWith({
      where: { id: 'sp-united' },
      data: { adapterClass: 'XpresionShippingProviderAdapter:UNITEDEXPRESS' },
    });
    expect(create).not.toHaveBeenCalled();
  });

  describe('reprint', () => {
    const PRINT_REPLY = JSON.stringify({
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

    it('asks printawb for the AWB and keeps only the documents that came back', async () => {
      const { service, prisma } = setup(CONFIGURED);
      mockedPost.mockResolvedValue({ status: 200, body: PRINT_REPLY });
      await service.reprint('b1', 'admin1');

      const [url, payload] = mockedPost.mock.calls[0];
      expect(url).toBe('https://go.unitedexpress.in/api/v1/Awbentry/printawb');
      expect(payload).toEqual({
        UserID: 'TESTUSER',
        Password: 'test-password',
        CustomerCode: 'TESTUSER',
        AWBNo: '300002298',
        RequiredPerforma: 'Y',
      });
      const { data } = prisma.awbBooking.update.mock.calls[0][0];
      expect(Object.keys(data).sort()).toEqual(['labelPdf', 'performaPdf']);
      expect(Buffer.from(data.labelPdf).toString()).toBe('%PDF-label');
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'AWB_REPRINT' }),
        }),
      );
    });

    it('uses ICL’s own host and login key, following a UAT booking URL', async () => {
      const { service, prisma } = setup({
        AWB_ICL_USER_ID: 'TEST1',
        AWB_ICL_PASSWORD: 'test',
        AWB_ICL_CUSTOMER_CODE: 'TEST',
        AWB_ICL_URL:
          'https://uatcloud.iclinternational.in/api/v1/Awbentry/Awbentry',
      });
      prisma.awbBooking.findUnique.mockResolvedValueOnce({
        providerCode: 'ICL',
        status: 'SUCCESS',
        awbNo: '6000005372',
        forwardingNo: null,
      });
      mockedPost.mockResolvedValue({
        status: 200,
        body: JSON.stringify({
          Response: JSON.parse(PRINT_REPLY.replace('300002298', '6000005372')),
        }),
      });
      await service.reprint('b1', 'admin1');
      const [url, payload] = mockedPost.mock.calls[0];
      expect(url).toBe(
        'https://uatcloud.iclinternational.in/api/v1/Awbentry/printawb',
      );
      expect(payload).toMatchObject({ UserId: 'TEST1', AWBNo: '6000005372' });
      expect(payload).not.toHaveProperty('UserID');
    });

    it('refuses a booking without an AWB and sends nothing', async () => {
      const { service, prisma } = setup(CONFIGURED);
      prisma.awbBooking.findUnique.mockResolvedValueOnce({
        providerCode: 'UNITEDEXPRESS',
        status: 'FAILED',
        awbNo: null,
        forwardingNo: null,
      });
      await expect(service.reprint('b1', 'admin1')).rejects.toThrow(
        /no AWB number/,
      );
      expect(mockedPost).not.toHaveBeenCalled();
    });

    it('passes on the provider’s refusal and stores nothing', async () => {
      const { service, prisma } = setup(CONFIGURED);
      mockedPost.mockResolvedValue({
        status: 200,
        body: JSON.stringify({
          ResponseCode: 'RT02',
          Status: 'Failed',
          ErrorCode: '1',
          APIError: 'Invalid AWB',
        }),
      });
      await expect(service.reprint('b1', 'admin1')).rejects.toThrow(
        /Invalid AWB/,
      );
      expect(prisma.awbBooking.update).not.toHaveBeenCalled();
    });

    it('saves nothing when the reply is for a different AWB', async () => {
      const { service, prisma } = setup(CONFIGURED);
      mockedPost.mockResolvedValue({
        status: 200,
        body: PRINT_REPLY.replace('300002298', '300009999'),
      });
      await expect(service.reprint('b1', 'admin1')).rejects.toThrow(
        /sent back AWB 300009999 when asked for 300002298/,
      );
      expect(prisma.awbBooking.update).not.toHaveBeenCalled();
    });

    it('asks the provider once when the same print is requested twice at once', async () => {
      const { service } = setup(CONFIGURED);
      let release: (v: { status: number; body: string }) => void = () => {};
      mockedPost.mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      );
      const first = service.reprint('b1', 'admin1');
      await new Promise((r) => setImmediate(r));
      await expect(service.reprint('b1', 'admin1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      release({ status: 200, body: PRINT_REPLY });
      await first;
      expect(mockedPost).toHaveBeenCalledTimes(1);
    });

    it('says plainly when the provider cannot be reached', async () => {
      const { service, prisma } = setup(CONFIGURED);
      mockedPost.mockRejectedValue(
        Object.assign(new Error('getaddrinfo ENOTFOUND'), {
          code: 'ENOTFOUND',
        }),
      );
      await expect(service.reprint('b1', 'admin1')).rejects.toThrow(
        /Could not reach United Express \(ENOTFOUND\)/,
      );
      expect(prisma.awbBooking.update).not.toHaveBeenCalled();
    });

    it('never puts the password in what it returns or logs', async () => {
      const { service, prisma } = setup(CONFIGURED);
      mockedPost.mockResolvedValue({ status: 200, body: PRINT_REPLY });
      const dto = await service.reprint('b1', 'admin1');
      expect(JSON.stringify(dto)).not.toContain('test-password');
      expect(JSON.stringify(prisma.auditLog.create.mock.calls)).not.toContain(
        'test-password',
      );
    });
  });

  it('builds the label from the request as it was sent', async () => {
    const { service, prisma } = setup(CONFIGURED);
    prisma.awbBooking.findUnique.mockResolvedValueOnce({
      id: 'b1',
      providerCode: 'UNITEDEXPRESS',
      customerRefNo: 'NW-ABC123',
      status: 'SUCCESS',
      awbNo: '300002298',
      forwardingNo: '1Z999',
      createdAt: new Date('2026-11-20T10:00:00Z'),
      request: {
        Password: '********',
        OriginName: 'HYD',
        DestinationName: 'CA',
        ShipperName: 'Latha Reddy',
        ShipperContact: 'Latha Reddy',
        ShipperCity: 'Secunderabad',
        ShipperMobile: '9849012345',
        ConsigneeName: 'Maple Foods Ltd',
        ConsigneeContact: 'Ravi Kumar',
        ConsigneeAdd1: '88 Bloor St',
        ConsigneeAdd2: 'Unit 4',
        ConsigneeCity: 'Toronto',
        ConsigneeState: 'ON',
        ConsigneePin: 'M4W 3L4',
        ConsigneeTelno: '4165550134',
        ConsigneeMobile: '',
        VendorName: 'UPS',
        ServiceName: 'UPS SAVER',
        Pieces: '2',
        Weight: '5.000',
        Dox_Spx: 'SPX',
        Content: 'PICKLES',
      },
    });
    const label = await service.labelData('b1');
    expect(label).toMatchObject({
      awbNo: '300002298',
      forwardingNo: '1Z999',
      providerName: 'United Express',
      vendorName: 'UPS',
      serviceName: 'UPS SAVER',
      pieces: 2,
      weightKg: '5.000',
      shipper: { name: 'Latha Reddy', contact: '', country: 'IN' },
      consignee: {
        name: 'Maple Foods Ltd',
        contact: 'Ravi Kumar',
        address1: '88 Bloor St',
        address2: 'Unit 4',
        country: 'CA',
        phone: '4165550134',
      },
    });
    expect(JSON.stringify(label)).not.toContain('********');
  });
});
