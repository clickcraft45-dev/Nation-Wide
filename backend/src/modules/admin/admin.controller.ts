import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type {
  AnalyticsDto,
  CommandCentreDto,
  DashboardSummaryDto,
  ProfitLossDto,
} from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { AdminService } from './admin.service';
import { CommandCentreService } from './command-centre.service';
import { AnalyticsService } from './analytics.service';
import { ProfitLossService } from './profit-loss.service';
import { QueryAnalyticsDto } from './dto/query-analytics.dto';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly commandCentreService: CommandCentreService,
    private readonly analyticsService: AnalyticsService,
    private readonly profitLossService: ProfitLossService,
  ) {}

  @Get('ping')
  @Roles('ADMIN')
  ping(@CurrentUser() user: JwtPayload): { message: string; user: JwtPayload } {
    return { message: 'pong', user };
  }

  @Get('dashboard-summary')
  @Roles('ADMIN')
  dashboardSummary(): Promise<DashboardSummaryDto> {
    return this.adminService.getDashboardSummary();
  }

  /**
   * The company-wide picture: money in against money out, where the work is, and who is doing it.
   * SUPER_ADMIN only — it puts payroll, rent and margin on one screen, which is exactly the view
   * an ordinary admin has no business opening.
   */
  @Get('command-centre')
  @Roles('SUPER_ADMIN')
  commandCentre(@Query() query: QueryAnalyticsDto): Promise<CommandCentreDto> {
    return this.commandCentreService.get(query.from, query.to);
  }

  /**
   * Profit and loss: each paid order split into the carrier's rate-sheet cost, GST and
   * NationWide's margin, less the running costs. SUPER_ADMIN only, like the command centre.
   */
  @Get('profit-loss')
  @Roles('SUPER_ADMIN')
  profitLoss(@Query() query: QueryAnalyticsDto): Promise<ProfitLossDto> {
    return this.profitLossService.get(query.from, query.to);
  }

  /** Dashboard and reports figures for an IST day range, with the window before it to compare. */
  @Get('analytics')
  @Roles('ADMIN')
  analytics(@Query() query: QueryAnalyticsDto): Promise<AnalyticsDto> {
    return this.analyticsService.get(query.from, query.to);
  }
}
