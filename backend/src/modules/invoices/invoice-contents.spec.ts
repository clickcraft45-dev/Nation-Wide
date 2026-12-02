import {
  cleanShipment,
  shipmentExtras,
  cleanCustomBoxes,
  contentsSummary,
  invoiceConsignee,
  orderContentsBoxes,
} from './invoice-contents';

describe('orderContentsBoxes', () => {
  it('groups items under the box they were packed in, with its weight and size', () => {
    const boxes = orderContentsBoxes(
      [
        {
          description: 'Steel masala box sets',
          quantity: 2,
          unitValue: 850,
          box: 1,
        },
        { description: 'Cotton sarees', quantity: 4, unitValue: 1200, box: 2 },
      ],
      [
        { weightKg: 21.8, lengthCm: 61, widthCm: 42, heightCm: 24 },
        { weightKg: 9.4 },
      ],
    );
    expect(boxes).toEqual([
      {
        weightKg: 21.8,
        dimensions: '61*42*24',
        items: [
          { description: 'Steel masala box sets', quantity: 2, rate: 850 },
        ],
      },
      {
        weightKg: 9.4,
        dimensions: null,
        items: [{ description: 'Cotton sarees', quantity: 4, rate: 1200 }],
      },
    ]);
  });

  it('puts items with no box recorded in box 1', () => {
    const boxes = orderContentsBoxes(
      [{ description: 'Pickles', quantity: 3, unitValue: 240 }],
      null,
    );
    expect(boxes).toHaveLength(1);
    expect(boxes[0].items[0]).toEqual({
      description: 'Pickles',
      quantity: 3,
      rate: 240,
    });
  });

  it('prints nothing when no items were recorded', () => {
    expect(orderContentsBoxes(null, [{ weightKg: 5 }])).toEqual([]);
    expect(orderContentsBoxes([{ description: '  ' }], null)).toEqual([]);
  });
});

describe('cleanCustomBoxes', () => {
  it('drops blank item rows and empty boxes', () => {
    expect(
      cleanCustomBoxes([
        {
          weightKg: 12.5,
          dimensions: ' 50*40*30 ',
          items: [
            { description: 'Books', quantity: 10, rate: 300 },
            { description: '', quantity: 0, rate: 0 },
          ],
        },
        {
          weightKg: 0,
          dimensions: '',
          items: [{ description: ' ', quantity: 1, rate: 1 }],
        },
      ]),
    ).toEqual([
      {
        weightKg: 12.5,
        dimensions: '50*40*30',
        items: [{ description: 'Books', quantity: 10, rate: 300 }],
      },
    ]);
  });
});

describe('invoiceConsignee', () => {
  it('prints the delivery address from the quote, blanks left out', () => {
    expect(
      invoiceConsignee({
        destName: 'Anitha Rao',
        destPhone: '+1 214 555 0142',
        destAddressLine1: '4521 Cedar Springs Rd',
        destAddressLine2: ' ',
        destCity: 'Dallas',
        destState: 'TX',
        destPostalCode: '75219',
        destCountry: 'United States',
      }),
    ).toEqual({
      name: 'Anitha Rao',
      phone: '+1 214 555 0142',
      addressLines: ['4521 Cedar Springs Rd', 'Dallas, TX 75219'],
      country: 'United States',
    });
  });

  it('has nothing to print without a quote', () => {
    expect(invoiceConsignee(null)).toBeNull();
  });
});

describe('contentsSummary', () => {
  it('counts boxes and pieces and adds up the weight', () => {
    expect(
      contentsSummary([
        {
          weightKg: 21.8,
          items: [
            { description: 'Masala box', quantity: 2, rate: 850 },
            { description: 'Pickle jar', quantity: 6, rate: 240 },
          ],
        },
        {
          weightKg: 9.4,
          items: [{ description: 'Saree', quantity: 4, rate: 1200 }],
        },
      ]),
    ).toEqual({ boxes: 2, items: 12, actualWeightKg: 31.2 });
  });
});

describe('freight bill details', () => {
  it('keeps the template, HSN, period, bank and named columns, and drops blanks', () => {
    const cleaned = cleanShipment({
      layout: 'FREIGHT_BILL',
      hsnCode: ' 9968 ',
      billingPeriod: { from: '2025-08-26', to: '' },
      bank: { name: 'HDFC Bank Ltd', ifsc: '', accountNo: ' 59239959191749 ' },
      extraColumns: ['US Inbound Fee', '  ', 'Handling'],
    });
    const extras = shipmentExtras(cleaned);
    expect(extras.layout).toBe('FREIGHT_BILL');
    expect(extras.hsnCode).toBe('9968');
    expect(extras.billingPeriod).toEqual({ from: '2025-08-26', to: null });
    expect(extras.bank).toEqual({
      name: 'HDFC Bank Ltd',
      ifsc: null,
      accountNo: '59239959191749',
    });
    expect(extras.extraColumns).toEqual(['US Inbound Fee', 'Handling']);
  });

  it("prints the consignee's document as one line, and drops a type with no number", () => {
    const withGstin = shipmentExtras(
      cleanShipment({
        consignee: {
          name: 'Sowmya Exports',
          country: 'India',
          idLabel: 'GSTIN',
          idNumber: ' 36aapfs4821k1z3 ',
        },
      }),
    );
    expect(withGstin.consignee?.idLine).toBe('GSTIN 36AAPFS4821K1Z3');

    const typeOnly = shipmentExtras(
      cleanShipment({
        consignee: {
          name: 'Sowmya Exports',
          country: 'India',
          idLabel: 'PAN NO.',
          idNumber: '  ',
        },
      }),
    );
    expect(typeOnly.consignee?.idLine).toBeNull();
  });

  it('is the standard layout unless asked otherwise', () => {
    expect(shipmentExtras(null).layout).toBe('STANDARD');
    expect(shipmentExtras(null).extraColumns).toEqual([]);
  });
});
