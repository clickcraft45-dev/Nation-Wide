import {
  Controller,
  Get,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { DataExportSummaryDto } from '@nationwide/shared-types';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { PrismaService } from '../../database/prisma.service';
import { DataExportService } from './data-export.service';

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * The Data export page. ADMIN only (a super admin is an admin): the workbook holds every
 * customer's contact and KYC details. Every download is written to the audit log.
 */
@Controller('admin/data-export')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class DataExportController {
  constructor(
    private readonly exports: DataExportService,
    private readonly prisma: PrismaService,
  ) {}

  /** Each dataset with how many rows it would export for the range (or all time, with none). */
  @Get()
  summary(
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<DataExportSummaryDto> {
    return this.exports.summary(from || undefined, to || undefined);
  }

  @Get('download')
  async download(
    @Res({ passthrough: true }) res: Response,
    @CurrentUser() user: JwtPayload,
    @Query('datasets') datasets = '',
    @Query('from') from?: string,
    @Query('to') to?: string,
  ): Promise<StreamableFile> {
    const keys = datasets
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    const { file, counts } = await this.exports.workbook(
      keys,
      from || undefined,
      to || undefined,
    );

    await this.prisma.auditLog.create({
      data: {
        actorId: user.sub,
        action: 'DATA_EXPORTED',
        entity: 'DataExport',
        entityId: keys.length > 3 ? `${keys.length} datasets` : keys.join(','),
        after: { from: from || null, to: to || null, rows: counts },
      },
    });

    const span =
      from && to
        ? `${from}-to-${to}`
        : `all-time-${new Date().toISOString().slice(0, 10)}`;
    res.set({
      'Content-Type': XLSX_MIME,
      'Content-Disposition': `attachment; filename="nationwide-export-${span}.xlsx"`,
      'Content-Length': String(file.length),
    });
    // A StreamableFile, never a bare Buffer: Nest would send a Buffer as JSON.
    return new StreamableFile(file);
  }
}
