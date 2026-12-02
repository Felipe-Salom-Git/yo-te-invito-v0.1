import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { ConsentModule } from '../consent/consent.module';
import { MarketingPreferencesService } from './marketing-preferences.service';
import { RecipientUnsubscribeService } from './recipient-unsubscribe.service';
import { MeMarketingPreferencesController } from './me-marketing-preferences.controller';
import { PublicMarketingController } from '../../public/public-marketing.controller';

@Module({
  imports: [AuthModule, ConsentModule],
  controllers: [MeMarketingPreferencesController, PublicMarketingController],
  providers: [MarketingPreferencesService, RecipientUnsubscribeService],
  exports: [MarketingPreferencesService, RecipientUnsubscribeService],
})
export class MarketingPreferencesModule {}
