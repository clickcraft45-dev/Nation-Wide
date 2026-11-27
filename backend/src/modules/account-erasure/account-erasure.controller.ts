import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import type {
  CustomerErasurePreviewDto,
  StaffErasurePreviewDto,
} from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { AccountErasureService } from './account-erasure.service';
import { ForceDeleteDto } from './dto/force-delete.dto';

/**
 * Force delete, for customers, staff users and pickup partners. ADMIN only (a super admin is an
 * admin). GET shows what would be erased; POST does it, with the account's name typed to confirm.
 * See AccountErasureService for what goes and what stays.
 */
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AccountErasureController {
  constructor(private readonly erasure: AccountErasureService) {}

  @Get('customers/:id/force-delete')
  previewCustomer(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<CustomerErasurePreviewDto> {
    return this.erasure.previewCustomer(id);
  }

  @Post('customers/:id/force-delete')
  @HttpCode(200)
  forceDeleteCustomer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ForceDeleteDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.erasure.forceDeleteCustomer(id, dto.confirm, user.sub);
  }

  @Get('admin/users/:id/force-delete')
  previewStaff(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<StaffErasurePreviewDto> {
    return this.erasure.previewStaff(id);
  }

  @Post('admin/users/:id/force-delete')
  @HttpCode(200)
  forceDeleteStaff(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ForceDeleteDto,
    @CurrentUser() user: JwtPayload,
  ): Promise<StaffErasurePreviewDto> {
    return this.erasure.forceDeleteStaff(id, dto.confirm, user.sub, user.role);
  }
}
