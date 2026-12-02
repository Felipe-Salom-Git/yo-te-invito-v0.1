import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { CampaignContentService } from '../admin-campaigns/campaign-content.service';
import { MarketingContactsModule } from '../marketing-contacts/marketing-contacts.module';
import { MarketingGuard } from '../marketing/marketing.guard';
import { ConsentModule } from '../consent/consent.module';
import { CampaignAudienceService } from './campaign-audience.service';
import { CampaignDispatcherService } from './campaign-dispatcher.service';
import { CampaignMetricsService } from './campaign-metrics.service';
import { CampaignPlanningService } from './campaign-planning.service';
import { CampaignResendService } from './campaign-resend.service';
import { CampaignRunnerService } from './campaign-runner.service';
import { MarketingCampaignEngine } from './marketing-campaign-engine.service';
import { CampaignRecipientGuardService } from './campaign-recipient-guard.service';
import { CampaignAudienceEstimateService } from './campaign-audience-estimate.service';
import { CampaignCancelService } from './campaign-cancel.service';
import { CampaignConfigService } from './campaign-config';
import { CampaignConfirmationService } from './campaign-confirmation.service';
import { MarketingCampaignsController, MarketingPublicationsController, MarketingSendersController, MarketingTemplatesController } from './marketing-campaigns.controller';
import { MarketingCampaignsService } from './marketing-campaigns.service';
import { MarketingSendersService } from './marketing-senders.service';
import { MarketingTemplatesService } from './marketing-templates.service';
import { PublicationResolverService } from './publication-resolver.service';

/**
 * M5 (D-MKT-39…47) — Email campaigns of the Marketing area. MARKETING creates, confirms, schedules and cancels its own campaigns;
 * ADMIN supervises (read, stop, authorised senders) and has no tool of its own to write campaigns. Nothing is sent from here while
 * the engine switch is off (see `CampaignConfigService`). It does NOT touch the legacy ADMIN campaigns module.
 */
@Module({
  imports: [AuthModule, MarketingContactsModule, ConsentModule],
  controllers: [MarketingCampaignsController, MarketingTemplatesController, MarketingSendersController, MarketingPublicationsController],
  providers: [
    MarketingGuard,
    CampaignConfigService,
    CampaignContentService,
    PublicationResolverService,
    MarketingSendersService,
    MarketingTemplatesService,
    CampaignAudienceEstimateService,
    CampaignAudienceService,
    CampaignRecipientGuardService,
    MarketingCampaignsService,
    CampaignConfirmationService,
    CampaignCancelService,
    CampaignDispatcherService,
    CampaignRunnerService,
    CampaignResendService,
    CampaignMetricsService,
    CampaignPlanningService,
    MarketingCampaignEngine,
  ],
  exports: [CampaignConfigService, PublicationResolverService, CampaignAudienceEstimateService, CampaignAudienceService, CampaignRecipientGuardService, MarketingCampaignsService, CampaignRunnerService, CampaignDispatcherService],
})
export class MarketingCampaignsModule {}
