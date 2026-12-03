import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import type {
  ConsolidatedOrderCandidateDto,
  InvoiceBatchResultDto,
  InvoiceDto,
  InvoiceListDto,
  InvoiceStatementDto,
} from '@nationwide/shared-types';
import { InvoiceStatementQueryDto } from './dto/invoice-statement.dto';
import { InvoicesService } from './invoices.service';
import { toInvoiceDto } from './invoice.mapper';
import { ConsolidateInvoiceDto } from './dto/consolidate-invoice.dto';
import { PreviewConsolidatedDto } from './dto/preview-consolidated.dto';
import { SendInvoicesDto } from './dto/send-invoices.dto';
import { CancelInvoiceDto } from './dto/cancel-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { QueryInvoicesDto } from './dto/query-invoices.dto';
import { CreateCustomInvoiceDto } from './dto/create-custom-invoice.dto';
import { CustomsInvoiceInput } from './dto/customs-invoice.dto';
import { InvoicePdfService } from './invoice-pdf.service';

// ADMIN only. Issuing a tax invoice is a financial act with a permanent, numbered record — the
// same bar as pricing.
@Controller('admin/invoices')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminInvoicesController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly pdfService: InvoicePdfService,
  ) {}

  /**
   * A customs invoice for a personal shipment, rendered from what the admin typed and returned as
   * a download. Nothing is stored and no number is taken: it is a customs declaration that travels
   * with the boxes, not a GST tax invoice.
   */
  @Post('customs/pdf')
  async customsPdf(
    @Body() dto: CustomsInvoiceInput,
    @Res() res: Response,
  ): Promise<void> {
    const signature = dto.pickupId
      ? await this.invoices.customsSignature(dto.pickupId)
      : null;
    const buffer = await this.pdfService.renderCustoms(dto, signature);
    const name = dto.consigneeName
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="invoice-${name || 'customs'}-${dto.invoiceDate.slice(0, 10)}.pdf"`,
        'Content-Length': String(buffer.length),
      })
      .end(buffer);
  }

  /**
   * Every invoice one customer was issued over a period, with its totals: the monthly, quarterly,
   * yearly or custom statement. Ahead of the :id routes so "statement" is never read as an id.
   */
  @Get('statement')
  statement(
    @Query() query: InvoiceStatementQueryDto,
  ): Promise<InvoiceStatementDto> {
    return this.invoices.statement(query.customerId, query.from, query.to);
  }

  @Get('statement/pdf')
  async statementPdf(
    @Query() query: InvoiceStatementQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename } = await this.invoices.statementPdf(
      query.customerId,
      query.from,
      query.to,
    );
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(buffer.length),
      })
      .end(buffer);
  }

  @Get()
  async list(@Query() query: QueryInvoicesDto): Promise<InvoiceListDto> {
    const { items, total } = await this.invoices.list(query);
    return { items: items.map(toInvoiceDto), total };
  }

  /**
   * One invoice covering everything a customer paid for in a window.
   *
   * Replaces POST /generate, which issued one invoice per order across many customers. That
   * existed only because nothing invoiced automatically; OrdersService now bills an order the
   * moment its payment is recorded, so the bulk screen was a second route to documents that
   * already exist. This is the thing it could not do.
   */
  @Post('consolidate')
  async consolidate(
    @Body() dto: ConsolidateInvoiceDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<{ invoice: InvoiceDto; skipped: { orderId: string }[] }> {
    const { invoice, skipped } = await this.invoices.issueConsolidated(
      dto.customerId,
      dto.from,
      dto.to,
      user.sub,
      dto.orderIds,
    );
    return { invoice: toInvoiceDto(invoice), skipped };
  }

  /**
   * What a consolidated invoice over this window WOULD bill — read-only, issues nothing.
   *
   * A tax invoice is a numbered, permanent record that cannot simply be redone, so the office
   * sees the orders and ticks the ones it means to bill before any number is consumed.
   */
  @Get('consolidate/preview')
  previewConsolidated(
    @Query() query: PreviewConsolidatedDto,
  ): Promise<ConsolidatedOrderCandidateDto[]> {
    return this.invoices.previewConsolidated(
      query.customerId,
      query.from,
      query.to,
    );
  }

  // Kept next to consolidate: both issue numbers in the same statutory series and the two are
  // read together.
  @Post('custom')
  async createCustom(
    @Body() dto: CreateCustomInvoiceDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<InvoiceDto> {
    return toInvoiceDto(await this.invoices.issueCustom(dto, user.sub));
  }

  @Post('generate-for-order/:orderId')
  async generateForOrder(
    @Param('orderId') orderId: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<InvoiceDto> {
    return toInvoiceDto(
      await this.invoices.generateForOrder(orderId, user.sub),
    );
  }

  /**
   * After an AWB is mapped or changed: the order's invoice, redrawn with that AWB, for staff to
   * check. Sends nothing. `invoice` is null when the order is not paid yet.
   */
  @Post('review-for-shipment/:trackingNumber')
  async reviewForShipment(
    @Param('trackingNumber') trackingNumber: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<{ invoice: InvoiceDto | null }> {
    const invoice = await this.invoices.prepareForReview(
      trackingNumber,
      user.sub,
    );
    return { invoice: invoice ? toInvoiceDto(invoice) : null };
  }

  /** Corrections while reviewing, before the invoice is sent. */
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateInvoiceDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<InvoiceDto> {
    return toInvoiceDto(
      await this.invoices.updateBeforeSend(id, dto, user.sub),
    );
  }

  @Post('send')
  send(@Body() dto: SendInvoicesDto): Promise<InvoiceBatchResultDto> {
    return this.invoices.sendMany(dto.invoiceIds);
  }

  @Post(':id/cancel')
  async cancel(
    @Param('id') id: string,
    @Body() dto: CancelInvoiceDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<InvoiceDto> {
    return toInvoiceDto(await this.invoices.cancel(id, dto.reason, user.sub));
  }

  @Get(':id/pdf')
  async pdf(@Param('id') id: string, @Res() res: Response): Promise<void> {
    const { buffer, filename } = await this.invoices.readPdf(id);
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(buffer.length),
      })
      .end(buffer);
  }
}
