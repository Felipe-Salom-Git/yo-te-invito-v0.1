import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { PublicModule } from './public/public.module';
import { PublicPaymentsModule } from './modules/public-payments/public-payments.module';
import { ScannerModule } from './scanner/scanner.module';
import { FoundationTestModule } from './modules/foundation-test/foundation-test.module';
import { CourtesiesModule } from './modules/courtesies/courtesies.module';
import { ReferralsModule } from './modules/referrals/referrals.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { AuditModule } from './modules/audit/audit.module';
import { AdminModule } from './modules/admin/admin.module';
import { ProducerModule } from './modules/producer/producer.module';
import { OrderExpirationModule } from './modules/order-expiration/order-expiration.module';
import { TicketsModule } from './modules/tickets/tickets.module';
import { FraudModule } from './modules/fraud/fraud.module';
import { MeModule } from './modules/me/me.module';
import { PayoutsModule } from './modules/payouts/payouts.module';
import { GastroModule } from './modules/gastro/gastro.module';
import { HotelModule } from './modules/hotel/hotel.module';
import { ProfilesModule } from './modules/profiles/profiles.module';
import { ReferrerModule } from './modules/referrer/referrer.module';
import { ReviewDisputesModule } from './modules/review-disputes/review-disputes.module';
import { LegalModule } from './modules/legal/legal.module';
import { AuthModule } from './auth/auth.module';
import { EmailModule } from './email/email.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { ScannerAccountsModule } from './modules/scanner-accounts/scanner-accounts.module';
import { GeoModule } from './modules/geo/geo.module';
import { ActivityCouponsModule } from './modules/activity-coupons/activity-coupons.module';
import { MarketingPreferencesModule } from './modules/marketing-preferences/marketing-preferences.module';
import { AdminCampaignsModule } from './modules/admin-campaigns/admin-campaigns.module';
import { MarketingModule } from './modules/marketing/marketing.module';
import { AdminMarketingStaffModule } from './modules/admin-marketing-staff/admin-marketing-staff.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { ConsentModule } from './modules/consent/consent.module';
import { MarketingContactsModule } from './modules/marketing-contacts/marketing-contacts.module';
import { MarketingAnalyticsModule } from './modules/marketing-analytics/marketing-analytics.module';
import { ConsumerProfileModule } from './modules/consumer-profile/consumer-profile.module';
import { BenefitAgreementsModule } from './modules/benefit-agreements/benefit-agreements.module';
import { BenefitSettlementsModule } from './modules/benefit-settlements/benefit-settlements.module';
import { CourtesyCreditLedgerModule } from './modules/courtesy-credit-ledger/courtesy-credit-ledger.module';

import { MarketingCampaignsModule } from './modules/marketing-campaigns/marketing-campaigns.module';
import { MarketingExternalContactsModule } from './modules/marketing-external-contacts/marketing-external-contacts.module';
import { DoubleOptInModule } from './modules/double-opt-in/double-opt-in.module';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';

@Module({
  imports: [
    RateLimitModule,
    MarketingCampaignsModule,
    MarketingExternalContactsModule,
    DoubleOptInModule,
    AuthModule,
    EmailModule,
    NotificationsModule,
    ScheduleModule.forRoot(),
    PrismaModule,
    HealthModule,
    PublicModule,
    PublicPaymentsModule,
    ScannerModule,
    FoundationTestModule,
    CourtesiesModule,
    ReferralsModule,
    ReviewsModule,
    AuditModule,
    AdminModule,
    ProducerModule,
    OrderExpirationModule,
    TicketsModule,
    FraudModule,
    MeModule,
    PayoutsModule,
    GastroModule,
    HotelModule,
    ProfilesModule,
    ReferrerModule,
    ReviewDisputesModule,
    LegalModule,
    UploadsModule,
    ScannerAccountsModule,
    GeoModule,
    ActivityCouponsModule,
    MarketingPreferencesModule,
    AdminCampaignsModule,
    MarketingModule,
    AdminMarketingStaffModule,
    ContactsModule,
    ConsentModule,
    MarketingContactsModule,
    MarketingAnalyticsModule,
    ConsumerProfileModule,
    BenefitAgreementsModule,
    BenefitSettlementsModule,
    CourtesyCreditLedgerModule,
  ],
})
export class AppModule {}
