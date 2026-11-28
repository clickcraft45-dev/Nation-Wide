import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { HealthController } from './health.controller';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { AppService } from './app.service';
import { PrismaModule } from './database/prisma.module';
import { RedisModule } from './database/redis.module';
import { RedisService } from './database/redis.service';
import { StorageModule } from './database/storage.module';
import { validateEnv } from './common/config/env.validation';
import { AuthModule } from './modules/auth/auth.module';
import { AdminModule } from './modules/admin/admin.module';
import { MailModule } from './modules/mail/mail.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { CustomersModule } from './modules/customers/customers.module';
import { B2bModule } from './modules/b2b/b2b.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ShipmentsModule } from './modules/shipments/shipments.module';
import { ProviderIntegrationModule } from './modules/provider-integration/provider-integration.module';
import { TrackingModule } from './modules/tracking/tracking.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PickupRequestsModule } from './modules/pickup-requests/pickup-requests.module';
import { PincodesModule } from './modules/pincodes/pincodes.module';
import { InvoicesModule } from './modules/invoices/invoices.module';
import { ReceiptsModule } from './modules/receipts/receipts.module';
import { AccountErasureModule } from './modules/account-erasure/account-erasure.module';
import { DataExportModule } from './modules/data-export/data-export.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { CouponsModule } from './modules/coupons/coupons.module';
import { AwbBookingModule } from './modules/awb-booking/awb-booking.module';
import { ItemCatalogModule } from './modules/item-catalog/item-catalog.module';
import { AnnouncementsModule } from './modules/announcements/announcements.module';
import { OnlinePaymentsModule } from './modules/online-payments/online-payments.module';
import { RedisThrottlerStorage } from './common/throttler/redis-throttler.storage';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // Applied globally via APP_GUARD below — this is the lenient default (300 req/min/IP).
    // Sensitive endpoints (login/register/refresh/change-password/quote+pickup-request creation/
    // payment collection) apply a much stricter @Throttle override directly on the route to
    // blunt brute-force/credential-stuffing/spam without rate-limiting the rest of the API.
    // Counters live in Redis (see RedisThrottlerStorage), not in each process's memory: with
    // WEB_CONCURRENCY > 1 the default in-memory storage gives every worker its own allowance,
    // which quietly multiplies every limit here — including the login ones — by the worker count.
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [RedisService],
      useFactory: (redis: RedisService) => ({
        throttlers: [{ ttl: 60_000, limit: 300 }],
        storage: new RedisThrottlerStorage(redis),
      }),
    }),
    PrismaModule,
    RedisModule,
    StorageModule,
    AuthModule,
    MailModule,
    ReviewsModule,
    AdminModule,
    CustomersModule,
    B2bModule,
    ShipmentsModule,
    OrdersModule,
    ProviderIntegrationModule,
    TrackingModule,
    NotificationsModule,
    PickupRequestsModule,
    PincodesModule,
    InvoicesModule,
    ReceiptsModule,
    AccountErasureModule,
    DataExportModule,
    ExpensesModule,
    CouponsModule,
    AwbBookingModule,
    ItemCatalogModule,
    AnnouncementsModule,
    OnlinePaymentsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
  ],
})
export class AppModule {}
