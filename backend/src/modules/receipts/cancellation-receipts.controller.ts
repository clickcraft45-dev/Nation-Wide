import { Controller, Get, Param, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type {
  CancellationReceiptDto,
  CancellationReceiptListDto,
} from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { CancellationReceiptsService } from './cancellation-receipts.service';
import { toCancellationReceiptDto } from './cancellation-receipt.mapper';

function sendPdf(
  res: Response,
  { buffer, filename }: { buffer: Buffer; filename: string },
) {
  res
    .status(200)
    .set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': String(buffer.length),
    })
    .end(buffer);
}

/** ADMIN only, like the invoice and receipt controllers: these are numbered financial records. */
@Controller('admin/cancellation-receipts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminCancellationReceiptsController {
  constructor(private readonly receipts: CancellationReceiptsService) {}

  @Get()
  async list(): Promise<CancellationReceiptListDto> {
    const [items, missingCount] = await Promise.all([
      this.receipts.list({}),
      this.receipts.countMissing(),
    ]);
    return { items: items.map(toCancellationReceiptDto), missingCount };
  }

  /** Issues a receipt for every cancelled order that has none (older cancellations, failures). */
  @Post('issue-missing')
  issueMissing(
    @CurrentUser() user: JwtPayload,
  ): Promise<{ issued: number; failed: number }> {
    return this.receipts.issueMissing(user.sub);
  }

  @Post('for-order/:orderId')
  async issueForOrder(
    @Param('orderId') orderId: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<CancellationReceiptDto> {
    return toCancellationReceiptDto(
      await this.receipts.issueForOrder(orderId, user.sub),
    );
  }

  @Get(':id/pdf')
  async pdf(@Param('id') id: string, @Res() res: Response): Promise<void> {
    sendPdf(res, await this.receipts.readPdf(id));
  }
}

/** A customer's own cancellation receipts, scoped to their customerId. */
@Controller('cancellation-receipts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class CustomerCancellationReceiptsController {
  constructor(private readonly receipts: CancellationReceiptsService) {}

  @Get('me')
  async findMine(
    @CurrentUser() user: JwtPayload,
  ): Promise<CancellationReceiptDto[]> {
    const items = await this.receipts.listForCustomer(user.sub);
    return items.map(toCancellationReceiptDto);
  }

  @Get('me/:id/pdf')
  async pdf(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
    @Res() res: Response,
  ): Promise<void> {
    sendPdf(res, await this.receipts.readPdf(id, user.sub));
  }
}
