import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { ContactsModule } from '../contacts/contacts.module';
import { ConsumerContactSyncService } from './consumer-contact-sync.service';
import { ConsumerContextService } from './consumer-context.service';
import { PublicConsentTextController } from './public-consent-text.controller';

/** M3 — Consumer profile, contact sync, consent intents and public consent text (no CRM, no contact queries). */
@Module({
  imports: [PrismaModule, ContactsModule],
  controllers: [PublicConsentTextController],
  providers: [ConsumerContextService, ConsumerContactSyncService],
  exports: [ConsumerContextService, ConsumerContactSyncService],
})
export class ConsumerProfileModule {}
