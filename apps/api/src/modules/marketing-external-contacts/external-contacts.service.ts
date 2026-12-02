import { Injectable } from '@nestjs/common';
import { normalizeEmail, type ContactCorrectionBody, type ExternalContactResult, type IdentityChangeBody, type ManualContactBody } from '@yo-te-invito/shared';
import { CONSUMER_DEFAULT_PHONE_COUNTRY } from '@yo-te-invito/shared/consumer-profile';
import { normalizePhone } from '@yo-te-invito/shared/phone';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ContactsCaptureService } from '../contacts/contacts-capture.service';
import { ContactDomainError, computePayloadHash, isUniqueViolation, normalizePerson } from '../contacts/contacts.util';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { ExternalContactError } from './external-contact-errors';
import { ExternalContactLookupService } from './external-contact-lookup.service';

const joinName = (first?: string, last?: string) => `${first ?? ''} ${last ?? ''}`.replace(/\s+/g, ' ').trim();

/**
 * M5.2-S2 (D-MKT-55, D-MKT-59) — Manual capture, controlled correction and identity change of EXTERNAL contacts.
 * Nothing here grants consent nor reactivates anyone; registered users' data is never edited (their contact is `linkedUserId`/verified).
 * Alta manual y corrección controlada de contactos externos: ningún camino concede consentimiento.
 */
@Injectable()
export class ExternalContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly capture: ContactsCaptureService,
    private readonly lookup: ExternalContactLookupService,
    private readonly limiter: RateLimiterService,
    private readonly audit: MarketingAudit,
  ) {}

  /** Manual «Nuevo contacto»: an email is required (it identifies and deduplicates); the rest is optional and never invented. */
  async createManual(ctx: MarketingContext, body: ManualContactBody): Promise<ExternalContactResult> {
    await this.limiter.enforce(RATE_RULES.EXTERNAL_CONTACT_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    let person;
    try {
      person = normalizePerson({ fullName: joinName(body.firstName, body.lastName) || null, email: body.email, phone: body.phone ?? null, city: body.city ?? null }, CONSUMER_DEFAULT_PHONE_COUNTRY);
    } catch (error) {
      if (error instanceof ContactDomainError) throw new ExternalContactError('INVALID_INPUT', { fields: [...error.fields] });
      throw error;
    }
    if (!person.email) throw new ExternalContactError('INVALID_INPUT', { fields: ['email'] });

    // A suppressed or unavailable contact is never touched (no reactivation, D-MKT-61).
    const state = (await this.lookup.classifyEmails(ctx.tenantId, [person.email])).get(person.email);
    if (state?.state === 'SUPPRESSED') return { contactId: state.contactId, outcome: 'SKIPPED_SUPPRESSED', replayed: false, appliedFields: [], ignoredFields: [] };
    if (state?.state === 'UNAVAILABLE') return { contactId: null, outcome: 'SKIPPED_UNAVAILABLE', replayed: false, appliedFields: [], ignoredFields: [] };

    const result = await this.capture
      .capture({
        tenantId: ctx.tenantId,
        kind: 'MARKETING_MANUAL_CAPTURE',
        channel: 'MARKETING_MANUAL',
        requestKey: `man-${ctx.userId}-${body.submissionKey}`,
        sourceEntityType: body.sourceReference ? 'ExternalReference' : null,
        sourceEntityId: body.sourceReference ?? null,
        actorUserId: ctx.userId,
        defaultPhoneCountry: CONSUMER_DEFAULT_PHONE_COUNTRY,
        person: { fullName: person.fullName, email: person.email, phone: person.phone, city: person.city },
        // An employee can never declare «the holder asked»; a manual entry has no communication basis (D-MKT-58).
        provenance: { declaredSource: body.declaredSource as never, captureBasis: 'NO_COMMUNICATION_BASIS', evidenceKind: null },
      })
      .catch((error) => {
        if (error instanceof ContactDomainError && error.code === 'INVALID_INPUT') throw new ExternalContactError('INVALID_INPUT', { fields: [...error.fields] });
        if (error instanceof ContactDomainError && error.code === 'IDEMPOTENCY_CONFLICT') throw new ExternalContactError('INVALID_INPUT');
        throw error;
      });
    if (result.status !== 'OK') return { contactId: null, outcome: 'SKIPPED_UNAVAILABLE', replayed: false, appliedFields: [], ignoredFields: [] };
    if (!result.replayed) {
      await this.audit.record(ctx, {
        action: 'MARKETING_CONTACT_CREATED',
        entityType: 'Contact',
        entityId: result.contactId,
        metadata: { outcome: result.outcome, declaredSource: body.declaredSource, appliedFields: result.appliedFields },
      });
    }
    const outcome = result.outcome === 'CONTACT_CREATED' ? 'CREATED' : result.outcome === 'CONTACT_MATCHED_RESTRICTED' ? 'MATCHED_RESTRICTED' : 'MATCHED';
    return { contactId: result.contactId, outcome, replayed: result.replayed, appliedFields: result.appliedFields, ignoredFields: result.ignoredFields };
  }

  /**
   * Corrects the name and/or the city of an EXTERNAL contact. A field is editable only while it is empty or `CAPTURED`: a value that came
   * from an account or that the holder declared is never overwritten. Registered, verified, deleted or anonymized contacts are refused.
   */
  async correct(ctx: MarketingContext, contactId: string, body: ContactCorrectionBody): Promise<{ contactId: string; appliedFields: string[]; replayed: boolean }> {
    await this.limiter.enforce(RATE_RULES.EXTERNAL_CONTACT_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    const wantsName = body.fullName !== undefined || body.firstName !== undefined || body.lastName !== undefined;
    const newName = wantsName ? (body.fullName !== undefined ? body.fullName.replace(/\s+/g, ' ').trim() : joinName(body.firstName, body.lastName)) : undefined;
    const newCity = body.city === undefined ? undefined : body.city === null ? null : body.city.replace(/\s+/g, ' ').trim() || null;
    if (newName === '') throw new ExternalContactError('INVALID_INPUT', { fields: ['fullName'] });
    const requestKey = `cor-${ctx.userId}-${body.submissionKey}`;
    const payloadHash = computePayloadHash([contactId, newName ?? null, newCity === undefined ? '~' : newCity]);

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${contactId} AND "tenantId" = ${ctx.tenantId} FOR UPDATE`;
      const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId: ctx.tenantId } });
      if (!contact || contact.deletedAt || contact.anonymizedAt) throw new ExternalContactError('CONTACT_NOT_FOUND');
      const prior = await tx.contactInteraction.findFirst({ where: { tenantId: ctx.tenantId, sourceChannel: 'MARKETING_MANUAL', requestKey } });
      if (prior) {
        if (prior.payloadHash === payloadHash && prior.contactId === contactId) return { contactId, appliedFields: prior.appliedFields, replayed: true };
        throw new ExternalContactError('INVALID_INPUT');
      }
      const identities = await tx.contactIdentity.findMany({ where: { tenantId: ctx.tenantId, contactId, retiredAt: null } });
      if (contact.linkedUserId !== null || identities.some((i) => i.verifiedAt !== null)) throw new ExternalContactError('CONTACT_NOT_EDITABLE');
      const data: Record<string, unknown> = {};
      const applied: string[] = [];
      const editable = (value: string | null, trust: string | null) => value === null || trust === 'CAPTURED';
      if (newName !== undefined && newName !== contact.fullName) {
        if (!editable(contact.fullName, contact.fullNameTrust)) throw new ExternalContactError('CONTACT_NOT_EDITABLE');
        data.fullName = newName;
        data.fullNameTrust = 'CAPTURED';
        applied.push('fullName');
      }
      if (newCity !== undefined && newCity !== contact.city) {
        if (!editable(contact.city, contact.cityTrust)) throw new ExternalContactError('CONTACT_NOT_EDITABLE');
        data.city = newCity;
        data.cityTrust = newCity === null ? null : 'CAPTURED';
        applied.push('city');
      }
      if (applied.length === 0) throw new ExternalContactError('NOTHING_TO_UPDATE');
      await tx.contact.update({ where: { id: contactId }, data });
      await tx.contactInteraction.create({
        data: { tenantId: ctx.tenantId, contactId, kind: 'MARKETING_CORRECTION', sourceChannel: 'MARKETING_MANUAL', outcome: 'FIELDS_CORRECTED', appliedFields: applied, ignoredFields: [], requestKey, payloadHash, actorUserId: ctx.userId },
      });
      await this.audit.record(ctx, { action: 'MARKETING_CONTACT_UPDATED', entityType: 'Contact', entityId: contactId, metadata: { fields: applied } }, tx);
      return { contactId, appliedFields: applied, replayed: false };
    });
  }

  /**
   * Changes an email or phone WITHOUT editing the stored value: the old identity is retired and a new one is created (history kept).
   * Only for identities that are not verified and have no consent DECISION (a confirmed, revoked or suppressed address is never moved:
   * that would let a suppression or a revocation be evaded). Never merges contacts: an address that already belongs to another contact
   * is a conflict. The consent never travels to the new identity; pending confirmation requests of the old one are invalidated.
   */
  async changeIdentity(ctx: MarketingContext, contactId: string, body: IdentityChangeBody): Promise<{ contactId: string; identityType: 'EMAIL' | 'PHONE'; replayed: boolean }> {
    await this.limiter.enforce(RATE_RULES.EXTERNAL_CONTACT_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    const requestKey = `idc-${ctx.userId}-${body.submissionKey}`;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${contactId} AND "tenantId" = ${ctx.tenantId} FOR UPDATE`;
        const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId: ctx.tenantId } });
        if (!contact || contact.deletedAt || contact.anonymizedAt) throw new ExternalContactError('CONTACT_NOT_FOUND');
        const old = await tx.contactIdentity.findFirst({ where: { id: body.identityId, contactId, tenantId: ctx.tenantId } });
        if (!old) throw new ExternalContactError('CONTACT_NOT_FOUND');
        const type = old.type as 'EMAIL' | 'PHONE';
        let value: string | null;
        if (type === 'EMAIL') value = normalizeEmail(body.newValue);
        else {
          const p = normalizePhone(body.newValue, CONSUMER_DEFAULT_PHONE_COUNTRY);
          value = p.ok ? p.e164 : null;
        }
        if (!value) throw new ExternalContactError('INVALID_INPUT', { fields: [type === 'EMAIL' ? 'email' : 'phone'] });
        const payloadHash = computePayloadHash([contactId, old.id, value]);
        const prior = await tx.contactInteraction.findFirst({ where: { tenantId: ctx.tenantId, sourceChannel: 'MARKETING_MANUAL', requestKey } });
        if (prior) {
          if (prior.payloadHash === payloadHash && prior.contactId === contactId) return { contactId, identityType: type, replayed: true };
          throw new ExternalContactError('INVALID_INPUT');
        }
        if (old.retiredAt !== null || old.verifiedAt !== null || contact.linkedUserId !== null) throw new ExternalContactError('IDENTITY_NOT_EDITABLE');
        // Only DECISIONS block the change (granted, revoked, suppressed): a pending request is not one (its link is invalidated below).
        const history = await tx.commercialConsentEvent.count({ where: { tenantId: ctx.tenantId, identityId: old.id, action: { in: ['GRANTED', 'REVOKED', 'SUPPRESSED', 'SUPPRESSION_LIFTED'] } } });
        if (history > 0) throw new ExternalContactError('IDENTITY_NOT_EDITABLE');
        if (value === old.valueNormalized) throw new ExternalContactError('NOTHING_TO_UPDATE');
        if (type === 'EMAIL') {
          const other = await tx.contactIdentity.findFirst({ where: { tenantId: ctx.tenantId, emailUniqueKey: value } });
          if (other) throw new ExternalContactError('IDENTITY_IN_USE');
        }
        const own = await tx.contactIdentity.findFirst({ where: { contactId, type, valueNormalized: value } });
        if (own) throw new ExternalContactError('IDENTITY_PREVIOUSLY_USED');

        const now = new Date();
        await tx.contactIdentity.update({ where: { id: old.id }, data: { retiredAt: now, emailUniqueKey: null, primaryKey: null, isPrimary: false } });
        await tx.contactIdentity.create({
          data: { tenantId: ctx.tenantId, contactId, type, valueNormalized: value, emailUniqueKey: type === 'EMAIL' ? value : null, isPrimary: old.isPrimary, primaryKey: old.isPrimary ? type : null },
        });
        // A confirmation link issued for the old address must not be usable for the new one.
        await tx.contactConfirmationRequest.updateMany({
          where: { tenantId: ctx.tenantId, identityId: old.id, status: 'PENDING' },
          data: { status: 'INVALIDATED', activeKey: null, resolvedAt: now, resolutionCode: 'IDENTITY_CHANGED' },
        });
        await tx.contactInteraction.create({
          data: { tenantId: ctx.tenantId, contactId, kind: 'MARKETING_CORRECTION', sourceChannel: 'MARKETING_MANUAL', outcome: 'IDENTITY_CHANGED', appliedFields: [type === 'EMAIL' ? 'email' : 'phone'], ignoredFields: [], requestKey, payloadHash, actorUserId: ctx.userId },
        });
        await this.audit.record(ctx, { action: 'MARKETING_CONTACT_IDENTITY_CHANGED', entityType: 'Contact', entityId: contactId, metadata: { identityType: type } }, tx);
        return { contactId, identityType: type, replayed: false };
      });
    } catch (error) {
      // A concurrent change took the address first: it is a conflict, never a silent merge.
      if (isUniqueViolation(error)) throw new ExternalContactError('IDENTITY_IN_USE');
      throw error;
    }
  }
}
