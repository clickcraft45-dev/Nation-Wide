import { Module } from '@nestjs/common';
import { ShipmentsModule } from '../shipments/shipments.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { AwbBookingController } from './awb-booking.controller';
import { AwbBookingService } from './awb-booking.service';

@Module({
  // A booked AWB is mapped onto the order's shipment, which sends the GST invoice with it.
  imports: [ShipmentsModule, InvoicesModule],
  controllers: [AwbBookingController],
  providers: [AwbBookingService],
})
export class AwbBookingModule {}
