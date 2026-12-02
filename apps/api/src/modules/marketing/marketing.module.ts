import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { MarketingMeController } from './marketing-me.controller';
import { MarketingGuard } from './marketing.guard';

/**
 * M1-S2 — Internal Marketing area (MARKETING role only). No campaign or contact access yet.
 * Área interna de Marketing (solo rol MARKETING). Sin acceso a campañas ni contactos todavía.
 */
@Module({
  imports: [AuthModule],
  controllers: [MarketingMeController],
  providers: [MarketingGuard],
})
export class MarketingModule {}
