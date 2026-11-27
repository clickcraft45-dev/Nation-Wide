import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { ConsigneeSuggestionDto } from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { AddressBookService } from './address-book.service';

/**
 * Consignees across every customer's bookings, offered as an admin types a name, phone or PIN
 * (AWB entry, new order). ADMIN only: it spans every customer's delivery addresses.
 */
@Controller('admin/consignees')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class ConsigneeSearchController {
  constructor(private readonly addressBook: AddressBookService) {}

  @Get()
  search(@Query('q') q = ''): Promise<ConsigneeSuggestionDto[]> {
    return this.addressBook.searchConsignees(String(q).slice(0, 80));
  }
}
