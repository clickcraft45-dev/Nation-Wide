import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type {
  AwbBookingDto,
  AwbLabelDto,
  AwbPreviewDto,
  AwbProviderDto,
} from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { AwbBookingService, type AwbDocumentKind } from './awb-booking.service';

const DOCUMENT_KINDS: AwbDocumentKind[] = [
  'label',
  'performa',
  'boxLabel',
  'carrierLabel',
];

/**
 * Booking AWBs with the Xpresion resellers. ADMIN only, the same as mapping an AWB by hand: a
 * booking creates a real, billable shipment at the provider.
 *
 * The body is the AWB sheet as staff edited it. It is checked by parseAwbSheet rather than a DTO
 * class because it is one large nested form whose every leaf is text; the checks are the same.
 */
@Controller('admin/awb')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AwbBookingController {
  constructor(private readonly awb: AwbBookingService) {}

  @Get('providers')
  providers(): AwbProviderDto[] {
    return this.awb.providers();
  }

  /** The exact request a booking would send, password hidden. Calls nothing. */
  @Post('preview')
  @HttpCode(200)
  preview(@Body() body: unknown): AwbPreviewDto {
    return this.awb.preview(body);
  }

  @Post('book')
  book(
    @Body() body: unknown,
    @Query('force') force: string | undefined,
    @CurrentUser() user: JwtPayload,
  ): Promise<AwbBookingDto> {
    return this.awb.book(body, user.sub, force === 'true');
  }

  @Get('bookings')
  list(@Query('orderId') orderId?: string): Promise<AwbBookingDto[]> {
    if (orderId && !/^[0-9a-f-]{36}$/i.test(orderId))
      throw new BadRequestException('Invalid orderId');
    return this.awb.list(orderId);
  }

  /** What our NationWide-branded label prints for a booked AWB. Calls nothing outside. */
  @Get('bookings/:id/print-data')
  labelData(@Param('id', ParseUUIDPipe) id: string): Promise<AwbLabelDto> {
    return this.awb.labelData(id);
  }

  /**
   * Fetches the AWB's documents again from the provider's printawb and keeps them. Read-only at
   * the provider: it never books anything.
   */
  @Post('bookings/:id/reprint')
  @HttpCode(200)
  reprint(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: JwtPayload,
  ): Promise<AwbBookingDto> {
    return this.awb.reprint(id, user.sub);
  }

  @Get('bookings/:id/:kind')
  async document(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind') kind: string,
    @Res() res: Response,
  ): Promise<void> {
    if (!DOCUMENT_KINDS.includes(kind as AwbDocumentKind))
      throw new BadRequestException('Unknown document');
    const { bytes, filename } = await this.awb.document(
      id,
      kind as AwbDocumentKind,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(bytes);
  }
}
