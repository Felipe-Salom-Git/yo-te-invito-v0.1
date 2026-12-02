import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { ContactsModule } from '../contacts/contacts.module';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import { MarketingGuard } from '../marketing/marketing.guard';
import { ContactImportHistoryService } from './contact-import-history.service';
import { ContactImportService } from './contact-import.service';
import { ExternalContactLookupService } from './external-contact-lookup.service';
import { ExternalContactsConfigService } from './external-contacts.config';
import { ContactImportsController, ExternalContactsController } from './external-contacts.controller';
import { ExternalContactsService } from './external-contacts.service';

/**
 * M5.2 (D-MKT-55…63) — Captation of external contacts for the Marketing area: manual capture, controlled correction and imports
 * (CSV/XLSX). It reuses `ContactsCaptureService`; it creates no parallel contact base and grants NO consent. The double opt-in lives in
 * the consent area (S3). Captación de contactos externos sobre la base única de contactos.
 */
@Module({
  imports: [AuthModule, ContactsModule],
  controllers: [ExternalContactsController, ContactImportsController],
  providers: [MarketingGuard, MarketingAudit, ExternalContactsConfigService, ExternalContactLookupService, ExternalContactsService, ContactImportService, ContactImportHistoryService],
  exports: [ExternalContactLookupService, ExternalContactsConfigService],
})
export class MarketingExternalContactsModule {}
