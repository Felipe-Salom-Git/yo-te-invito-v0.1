import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { MarketingGuard } from '../marketing/marketing.guard';
import { ContactEligibilityBatchService } from './contact-eligibility-batch.service';
import { MarketingAudit } from './marketing-audit';
import { MarketingContactsController } from './marketing-contacts.controller';
import { MarketingContactsService } from './marketing-contacts.service';

/**
 * M4 (D-MKT-32…38) — READ-ONLY CRM of contacts for the Marketing area (MARKETING + ADMIN). It reads contacts, identities,
 * interactions and the consent ledger; it never writes them. The only writes of M4 are the saved segments and the audit log.
 */
@Module({
  imports: [AuthModule],
  controllers: [MarketingContactsController],
  providers: [MarketingGuard, ContactEligibilityBatchService, MarketingAudit, MarketingContactsService],
  exports: [MarketingContactsService, ContactEligibilityBatchService, MarketingAudit],
})
export class MarketingContactsModule {}
