import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PublicConsentTextController } from './public-consent-text.controller';

/** M3 — Consumer profile, consent intents and public consent text (no CRM, no contact queries). */
@Module({
  imports: [PrismaModule],
  controllers: [PublicConsentTextController],
})
export class ConsumerProfileModule {}
