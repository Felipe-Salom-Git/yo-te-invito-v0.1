import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { ConsentModule } from '../consent/consent.module';
import { ContactsModule } from '../contacts/contacts.module';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import { MarketingExternalContactsModule } from '../marketing-external-contacts/marketing-external-contacts.module';
import { MarketingGuard } from '../marketing/marketing.guard';
import { ConfirmationRequestService } from './confirmation-request.service';
import { DoubleOptInConfirmService } from './double-opt-in-confirm.service';
import { DoubleOptInConfigService } from './double-opt-in.config';
import { ConfirmationRequestsController, PublicSubscriptionsController } from './double-opt-in.controller';

/**
 * M5.2-S3 (D-MKT-60, D-MKT-61) — Operational double opt-in. The confirmation e-mails reuse the transactional queue but have their own
 * switch (`DOUBLE_OPT_IN_EMAILS_ENABLED`, off), budget (`DOUBLE_OPT_IN_DAILY_BUDGET`, 0), per-identity and per-IP limits and fail closed
 * without Redis. The grant is written only by `ConsentService.confirmDoubleOptIn`, after the holder's own confirmation.
 */
@Module({
  imports: [AuthModule, ConsentModule, ContactsModule, MarketingExternalContactsModule],
  controllers: [PublicSubscriptionsController, ConfirmationRequestsController],
  providers: [MarketingGuard, MarketingAudit, DoubleOptInConfigService, ConfirmationRequestService, DoubleOptInConfirmService],
  exports: [DoubleOptInConfigService],
})
export class DoubleOptInModule {}
