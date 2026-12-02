import { NotFoundException } from '@nestjs/common';
import { OrderPaymentProofService } from './order-payment-proof.service';

describe('OrderPaymentProofService.photos', () => {
  const findUnique = jest.fn();
  const presignGet = jest.fn((key: string) =>
    Promise.resolve(`https://s3.example/${key}`),
  );
  const service = new OrderPaymentProofService(
    { order: { findUnique } } as never,
    { presignGet } as never,
  );

  beforeEach(() => jest.clearAllMocks());

  it('lists the admin photo first, then the UPI screenshots from the pickup', async () => {
    findUnique.mockResolvedValue({
      paymentProofKey: 'orders/o-1/payment-proof-1.jpg',
      paymentProofName: 'bank-slip.jpg',
      pickupRequest: {
        photos: [
          { key: 'pickups/p-1/upi-1.jpg', label: 'UPI screenshot' },
          { key: 'pickups/p-1/upi-2.jpg', label: 'Second UPI payment' },
        ],
      },
    });

    expect(await service.photos('o-1')).toEqual([
      {
        label: 'bank-slip.jpg',
        url: 'https://s3.example/orders/o-1/payment-proof-1.jpg',
        source: 'ADMIN',
      },
      {
        label: 'UPI screenshot',
        url: 'https://s3.example/pickups/p-1/upi-1.jpg',
        source: 'PICKUP',
      },
      {
        label: 'Second UPI payment',
        url: 'https://s3.example/pickups/p-1/upi-2.jpg',
        source: 'PICKUP',
      },
    ]);
  });

  it('shows the UPI screenshot when no admin photo was attached', async () => {
    findUnique.mockResolvedValue({
      paymentProofKey: null,
      paymentProofName: null,
      pickupRequest: {
        photos: [{ key: 'pickups/p-1/upi-1.jpg', label: 'UPI screenshot' }],
      },
    });

    const photos = await service.photos('o-1');
    expect(photos).toHaveLength(1);
    expect(photos[0].source).toBe('PICKUP');
  });

  it('says so when there is nothing to show', async () => {
    findUnique.mockResolvedValue({
      paymentProofKey: null,
      paymentProofName: null,
      pickupRequest: null,
    });
    await expect(service.photos('o-1')).rejects.toThrow(NotFoundException);
  });
});
