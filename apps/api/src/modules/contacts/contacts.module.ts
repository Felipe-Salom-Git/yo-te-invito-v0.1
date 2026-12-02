import { Module } from '@nestjs/common';
import { ContactsCaptureService } from './contacts-capture.service';
import { ContactsLinkService } from './contacts-link.service';

/**
 * M2 — Centralized contact base. INTERNAL providers only: no controllers, no HTTP surface (D4/M2 scope).
 * Base centralizada de contactos: solo servicios internos, sin controllers ni superficie HTTP.
 * Registered so future modules (registration, Activities, Rentals) can import it; no existing flow calls it yet.
 */
@Module({
  providers: [ContactsCaptureService, ContactsLinkService],
  exports: [ContactsCaptureService, ContactsLinkService],
})
export class ContactsModule {}
