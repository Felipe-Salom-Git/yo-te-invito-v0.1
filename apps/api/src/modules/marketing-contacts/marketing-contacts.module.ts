import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { MarketingGuard } from '../marketing/marketing.guard';
import { ContactEligibilityBatchService } from './contact-eligibility-batch.service';
import { MarketingAudit } from './marketing-audit';
import { MarketingContactsController } from './marketing-contacts.controller';
import { MarketingContactsService } from './marketing-contacts.service';
import { MarketingQuota } from './marketing-quota';
import { MarketingRecipientsService } from './marketing-recipients.service';
import { MarketingSegmentsController } from './marketing-segments.controller';
import { MarketingSegmentsService } from './marketing-segments.service';
import { MarketingCaptationStatsService } from './marketing-captation-stats.service';
import { MarketingStatsService } from './marketing-stats.service';

/**
 * M4 (D-MKT-32…38) — CRM of contacts for the Marketing area (MARKETING + ADMIN). It reads contacts, identities, interactions and
 * the consent ledger and NEVER writes them. The only writes of M4 are the shared saved segments and the audit log.
 * There is no export: the recipients view is paginated, masked, quota-limited and audited (D-MKT-34).
 */
@Module({
  imports: [AuthModule],
  controllers: [MarketingContactsController, MarketingSegmentsController],
  providers: [
    MarketingGuard,
    ContactEligibilityBatchService,
    MarketingAudit,
    MarketingQuota,
    MarketingContactsService,
    MarketingSegmentsService,
    MarketingRecipientsService,
    MarketingStatsService,
    MarketingCaptationStatsService,
  ],
  exports: [MarketingContactsService, ContactEligibilityBatchService, MarketingAudit, MarketingStatsService, MarketingCaptationStatsService],
})
export class MarketingContactsModule {}
