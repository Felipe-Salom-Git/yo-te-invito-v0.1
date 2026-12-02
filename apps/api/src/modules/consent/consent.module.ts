import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { CommercialEligibilityService } from './commercial-eligibility.service';
import { ConsentOptOutService } from './consent-opt-out.service';
import { ConsentTextAdminController } from './consent-text-admin.controller';
import { ConsentTextService } from './consent-text.service';
import { ContactRetentionService } from './contact-retention.service';
import { ConsentService } from './consent.service';

/**
 * M2.1 — Centralized commercial consent ledger; M3 registers it with its first consumers (D-MKT-24): the consumer-profile module
 * (confirmation / reconfirmation / revocation by the holder), the opt-out bridge of the marketing preferences, and the ADMIN-only
 * management of the texts. There is NO endpoint that reads or lists contacts or ledger events, and the eligibility service is
 * still not used by any audience or worker (M5).
 */
@Module({
  imports: [AuthModule],
  controllers: [ConsentTextAdminController],
  providers: [ConsentService, ConsentTextService, ConsentOptOutService, CommercialEligibilityService, ContactRetentionService],
  exports: [ConsentService, ConsentTextService, ConsentOptOutService, CommercialEligibilityService, ContactRetentionService],
})
export class ConsentModule {}
