import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { ConsentModule } from '../consent/consent.module';
import { ContactsModule } from '../contacts/contacts.module';
import { ConsumerConsentService } from './consumer-consent.service';
import { ConsumerContactSyncService } from './consumer-contact-sync.service';
import { ConsumerContextService } from './consumer-context.service';
import { MeConsumerProfileController } from './me-consumer-profile.controller';
import { ProfileCompletionService } from './profile-completion.service';
import { PublicConsentTextController } from './public-consent-text.controller';

/** M3 — Consumer profile, contact sync, consent intents and public consent text (no CRM, no contact queries). */
@Module({
  imports: [PrismaModule, AuthModule, ContactsModule, ConsentModule],
  controllers: [PublicConsentTextController, MeConsumerProfileController],
  providers: [ConsumerContextService, ConsumerContactSyncService, ProfileCompletionService, ConsumerConsentService],
  exports: [ConsumerContextService, ConsumerContactSyncService, ProfileCompletionService, ConsumerConsentService],
})
export class ConsumerProfileModule {}
