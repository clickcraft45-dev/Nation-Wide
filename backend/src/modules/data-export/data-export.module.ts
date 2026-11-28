import { Module } from '@nestjs/common';
import { DataExportController } from './data-export.controller';
import { DataExportService } from './data-export.service';

/** The admin Data export: every business table as one Excel workbook. */
@Module({
  controllers: [DataExportController],
  providers: [DataExportService],
})
export class DataExportModule {}
