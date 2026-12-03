import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { MarketingGuard } from '../marketing/marketing.guard';
import { MarketingContactsModule } from '../marketing-contacts/marketing-contacts.module';
import { ActivityAnalyticsService } from './activity-analytics.service';
import { AnalyticsWindowService } from './analytics-window.service';
import { CampaignsAnalyticsService } from './campaigns-analytics.service';
import { CaptationAnalyticsService } from './captation-analytics.service';
import { ConsentsAnalyticsService } from './consents-analytics.service';
import { ContactsAnalyticsService } from './contacts-analytics.service';
import { DemographicsAnalyticsService } from './demographics-analytics.service';
import { MarketingAnalyticsController } from './marketing-analytics.controller';
import { MarketingAnalyticsService } from './marketing-analytics.service';

/**
 * M7 (D-MKT-81) — Marketing analytics: READ-ONLY aggregates over the existing models. It reuses the CRM filters and the captation
 * service (no second eligibility, consent or segmentation logic), owns no table and writes nothing.
 */
@Module({
  imports: [AuthModule, MarketingContactsModule],
  controllers: [MarketingAnalyticsController],
  providers: [
    MarketingGuard,
    AnalyticsWindowService,
    ContactsAnalyticsService,
    DemographicsAnalyticsService,
    CaptationAnalyticsService,
    ConsentsAnalyticsService,
    CampaignsAnalyticsService,
    ActivityAnalyticsService,
    MarketingAnalyticsService,
  ],
})
export class MarketingAnalyticsModule {}
