import { Module } from '@nestjs/common';
import { CommercialEligibilityService } from './commercial-eligibility.service';
import { ConsentTextService } from './consent-text.service';
import { ContactRetentionService } from './contact-retention.service';
import { ConsentService } from './consent.service';

/**
 * M2.1 — Centralized commercial consent ledger. INTERNAL providers only: no controllers, no HTTP surface.
 * Libro centralizado de consentimientos: solo servicios internos. Ningún flujo existente lo invoca todavía (D-MKT-24).
 * Intentionally NOT registered in `AppModule`: it is imported by the stage that integrates it (M3/M5).
 */
@Module({
  providers: [ConsentService, ConsentTextService, CommercialEligibilityService, ContactRetentionService],
  exports: [ConsentService, ConsentTextService, CommercialEligibilityService, ContactRetentionService],
})
export class ConsentModule {}
