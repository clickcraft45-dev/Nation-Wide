import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { IsBoolean, IsOptional } from 'class-validator';
import type { NotificationSettingDto } from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { NotificationSettingsService } from './notification-settings.service';

class UpdateNotificationSettingBody {
  @IsOptional()
  @IsBoolean()
  whatsappEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pushEnabled?: boolean;
}

/**
 * Turning automatic customer messages on and off. ADMIN only, the same bar as sending WhatsApp
 * by hand: switching off "pickup partner assigned" silences it for every customer at once.
 */
@Controller('admin/notification-settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminNotificationSettingsController {
  constructor(private readonly settings: NotificationSettingsService) {}

  @Get()
  list(): Promise<NotificationSettingDto[]> {
    return this.settings.list();
  }

  @Patch(':template')
  update(
    @Param('template') template: string,
    @Body() body: UpdateNotificationSettingBody,
    @CurrentUser() user: JwtPayload,
  ): Promise<NotificationSettingDto> {
    return this.settings.update(template, body, user.sub);
  }
}
