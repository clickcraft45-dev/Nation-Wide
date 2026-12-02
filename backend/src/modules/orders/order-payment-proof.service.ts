import { Injectable, NotFoundException } from '@nestjs/common';
import type { PaymentProofPhotoDto } from '@nationwide/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../../database/storage.service';
import { compressUpload } from '../expenses/receipt-upload';

/**
 * The photo that backs up a recorded payment: a UPI screenshot, a bank slip. The file goes to S3
 * and only its key is stored. A replaced photo is left in the bucket, not deleted, for the same
 * reason expense bills are: it is a financial record.
 */
@Injectable()
export class OrderPaymentProofService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async attach(
    id: string,
    upload: { buffer: Buffer; mimetype: string; originalname: string },
  ): Promise<void> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!order) throw new NotFoundException('Order not found');

    const file = await compressUpload(upload);
    const extension = file.originalname.split('.').pop()?.toLowerCase();
    const key = `orders/${id}/payment-proof-${Date.now()}${extension ? `.${extension}` : ''}`;
    await this.storage.put(key, file.buffer, file.mimetype);
    await this.prisma.order.update({
      where: { id },
      data: {
        paymentProofKey: key,
        paymentProofName: file.originalname.slice(0, 200),
      },
    });
  }

  /**
   * Every proof of payment for the order, behind five-minute links: the photo an admin attached
   * on Mark paid first, then the UPI screenshots the pickup partner took at the door, oldest
   * first. The partner's are saved against the pickup, not the order, which is why the Payments
   * screen used to show none of them.
   */
  async photos(id: string): Promise<PaymentProofPhotoDto[]> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: {
        paymentProofKey: true,
        paymentProofName: true,
        pickupRequest: {
          select: {
            photos: {
              where: { kind: 'PAYMENT' },
              orderBy: { createdAt: 'asc' },
              select: { key: true, label: true },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');

    const photos: PaymentProofPhotoDto[] = [];
    if (order.paymentProofKey) {
      photos.push({
        label: order.paymentProofName ?? 'Payment photo',
        url: await this.storage.presignGet(
          order.paymentProofKey,
          300,
          order.paymentProofName ?? undefined,
        ),
        source: 'ADMIN',
      });
    }
    for (const photo of order.pickupRequest?.photos ?? []) {
      photos.push({
        label: photo.label,
        url: await this.storage.presignGet(photo.key, 300),
        source: 'PICKUP',
      });
    }
    if (photos.length === 0) {
      throw new NotFoundException('This order has no payment photo attached');
    }
    return photos;
  }

  async url(id: string): Promise<string> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: { paymentProofKey: true, paymentProofName: true },
    });
    if (!order?.paymentProofKey) {
      throw new NotFoundException('This order has no payment photo attached');
    }
    return this.storage.presignGet(
      order.paymentProofKey,
      300,
      order.paymentProofName ?? undefined,
    );
  }
}
