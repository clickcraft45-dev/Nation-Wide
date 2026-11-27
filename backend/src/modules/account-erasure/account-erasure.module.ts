import { Module } from '@nestjs/common';
import { AccountErasureController } from './account-erasure.controller';
import { AccountErasureService } from './account-erasure.service';

/** Force delete of customer, staff and pickup partner accounts. */
@Module({
  controllers: [AccountErasureController],
  providers: [AccountErasureService],
})
export class AccountErasureModule {}
