import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
} from '@nestjs/common';
import type {
  CancellationQuoteDto,
  OrderDto,
  PaymentProofPhotoDto,
} from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { OrdersService } from '../orders/orders.service';
import { OrderPaymentProofService } from '../orders/order-payment-proof.service';
import { ReceiptUpload, requireReceipt } from '../expenses/receipt-upload';
import { toOrderDto } from '../orders/order.mapper';
import { SetOrderDueDto } from './dto/set-order-due.dto';
import { UpdateOrderPaymentDto } from './dto/update-order-payment.dto';
import { CancelOrderDto } from '../orders/dto/cancel-order.dto';
import { SetOrderReturnedDto } from './dto/set-order-returned.dto';
import { ForceCancelOrderDto } from './dto/force-cancel-order.dto';

@Controller('admin/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminOrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentProof: OrderPaymentProofService,
  ) {}

  // The photo of the proof of payment. Separate from the payment call because it is a multipart
  // upload, and a failed upload must not undo a payment that was recorded.
  @Post(':id/payment-proof')
  @ReceiptUpload()
  async uploadPaymentProof(
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<OrderDto> {
    await this.paymentProof.attach(id, requireReceipt(file));
    return toOrderDto(await this.ordersService.findOne(id));
  }

  @Get(':id/payment-proof')
  async paymentProofUrl(@Param('id') id: string): Promise<{ url: string }> {
    return { url: await this.paymentProof.url(id) };
  }

  // The admin's photo and the pickup partner's UPI screenshots together.
  @Get(':id/payment-proofs')
  paymentProofPhotos(@Param('id') id: string): Promise<PaymentProofPhotoDto[]> {
    return this.paymentProof.photos(id);
  }

  @Get(':id/cancellation-quote')
  quoteCancellation(@Param('id') id: string): Promise<CancellationQuoteDto> {
    return this.ordersService.quoteCancellation(id);
  }

  // Admins cancel on a customer's behalf (a phone call, a pickup that cannot happen) under the
  // same AWB cutoff — once a carrier holds the parcel this is not the way to stop it.
  @Post(':id/cancel')
  async cancel(
    @Param('id') id: string,
    @Body() dto: CancelOrderDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<OrderDto> {
    const order = await this.ordersService.cancel(id, dto.reason, user.sub);
    return toOrderDto(order);
  }

  // After the AWB, even in transit: the admin sets the refund, a cancellation receipt follows.
  @Post(':id/force-cancel')
  async forceCancel(
    @Param('id') id: string,
    @Body() dto: ForceCancelOrderDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<OrderDto> {
    return toOrderDto(
      await this.ordersService.forceCancel(
        id,
        dto.reason,
        dto.refundAmount,
        user.sub,
      ),
    );
  }

  // Whether the goods came back, which is a different question from whether the money did — see
  // OrdersService.setReturned.
  @Patch(':id/returned')
  async setReturned(
    @Param('id') id: string,
    @Body() dto: SetOrderReturnedDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<OrderDto> {
    const order = await this.ordersService.setReturned(
      id,
      dto.returned,
      dto.note,
      user.sub,
    );
    return toOrderDto(order);
  }

  @Patch(':id/due')
  async setDue(
    @Param('id') id: string,
    @Body() dto: SetOrderDueDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<OrderDto> {
    const order = await this.ordersService.setDue(id, dto, user.sub);
    return toOrderDto(order);
  }

  @Patch(':id/payment')
  async updatePayment(
    @Param('id') id: string,
    @Body() dto: UpdateOrderPaymentDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<OrderDto> {
    const order = await this.ordersService.updatePayment(id, dto, user.sub);
    return toOrderDto(order);
  }
}
