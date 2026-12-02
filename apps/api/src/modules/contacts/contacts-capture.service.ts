import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  MAX_ACTIVE_PHONE_IDENTITIES,
  calendarDateToDbDate,
  contactCaptureInputSchema,
  dbDateToCalendarDate,
  type ContactCaptureInput,
  type ContactCaptureOutcome,
  type ContactCaptureResult,
  type ContactPersonField,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ContactDomainError,
  ContactRetrySignal,
  computePayloadHash,
  isRetryable,
  normalizePerson,
  type NormalizedPerson,
} from './contacts.util';

const MAX_ATTEMPTS = 3;

type Tx = Prisma.TransactionClient;
type ContactRow = NonNullable<Awaited<ReturnType<Tx['contact']['findFirst']>>>;
type IdentityRow = NonNullable<Awaited<ReturnType<Tx['contactIdentity']['findFirst']>>>;

/**
 * M2-S3 — Central capture of contacts (D-MKT-13..16). INTERNAL service: no controller, no existing flow calls it.
 * Servicio interno de captura centralizada: sin controller y sin invocación desde flujos existentes.
 *
 * Guarantees / Garantías:
 *  - tenant isolation: every query is scoped by `tenantId`; the actor must belong to the same tenant;
 *  - identity: the normalized email deduplicates within the tenant; a phone NEVER merges (shared phones allowed);
 *  - precedence: anonymous captures only fill EMPTY fields of an unverified, unlinked contact and never overwrite;
 *    a linked or verified contact only receives an interaction (no field changes, no new identities);
 *  - deleted/anonymized contacts are never reused nor duplicated silently (`BLOCKED_CONTACT_UNAVAILABLE`);
 *  - idempotency by `(tenantId, channel, requestKey)` with a payload digest; one transaction per capture;
 *  - the history stores field NAMES (applied/ignored), never values; no consent, no campaign eligibility.
 */
@Injectable()
export class ContactsCaptureService {
  constructor(private readonly prisma: PrismaService) {}

  async capture(rawInput: unknown): Promise<ContactCaptureResult> {
    const parsed = contactCaptureInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? 'input')))];
      throw new ContactDomainError('INVALID_INPUT', 'Invalid capture input', fields);
    }
    const input = parsed.data;
    const person = normalizePerson(input.person, input.defaultPhoneCountry);
    const payloadHash = computePayloadHash([
      input.kind,
      input.channel,
      input.sourceEntityType,
      input.sourceEntityId,
      input.actorUserId,
      person.email,
      person.phone,
      person.fullName,
      person.city,
      person.birthDate,
      input.provenance?.declaredSource,
      input.provenance?.captureBasis,
      input.provenance?.evidenceKind,
    ]);

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.$transaction((tx) => this.captureInTransaction(tx, input, person, payloadHash));
      } catch (error) {
        // A concurrent request won a unique key (same requestKey or same active email): re-evaluate from scratch.
        if (isRetryable(error) && attempt < MAX_ATTEMPTS) continue;
        if (isRetryable(error)) {
          throw new ContactDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent capture did not settle');
        }
        throw error;
      }
    }
    throw new ContactDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent capture did not settle');
  }

  private async captureInTransaction(
    tx: Tx,
    input: ContactCaptureInput,
    person: NormalizedPerson,
    payloadHash: string,
  ): Promise<ContactCaptureResult> {
    const { tenantId } = input;
    const tenant = await tx.tenant.findFirst({ where: { id: tenantId, isActive: true, deletedAt: null }, select: { id: true } });
    if (!tenant) throw new ContactDomainError('TENANT_NOT_FOUND', 'Tenant not found or inactive');
    if (input.actorUserId) {
      const actor = await tx.user.findFirst({ where: { id: input.actorUserId, tenantId }, select: { id: true } });
      if (!actor) throw new ContactDomainError('ACTOR_TENANT_MISMATCH', 'Actor does not belong to the tenant');
    }

    const prior = await tx.contactInteraction.findFirst({
      where: { tenantId, sourceChannel: input.channel, requestKey: input.requestKey },
    });
    if (prior) {
      if (prior.payloadHash !== null && prior.payloadHash === payloadHash) {
        return {
          status: 'OK',
          outcome: prior.outcome as ContactCaptureOutcome,
          contactId: prior.contactId,
          replayed: true,
          appliedFields: prior.appliedFields as ContactPersonField[],
          ignoredFields: prior.ignoredFields as ContactPersonField[],
          possibleDuplicateContactIds: [],
        };
      }
      throw new ContactDomainError('IDEMPOTENCY_CONFLICT', 'The requestKey was already used with a different payload');
    }

    const matchedIdentity = person.email
      ? await tx.contactIdentity.findFirst({ where: { tenantId, emailUniqueKey: person.email } })
      : null;

    let contactId: string;
    let outcome: ContactCaptureOutcome;
    let applied: ContactPersonField[];
    let ignored: ContactPersonField[] = [];

    if (matchedIdentity) {
      const matched = await this.lockAndLoad(tx, tenantId, matchedIdentity.contactId);
      if (!matched || matched.contact.deletedAt || matched.contact.anonymizedAt) {
        return { status: 'BLOCKED_CONTACT_UNAVAILABLE' };
      }
      // The identity was read before the lock: if it was retired or re-keyed meanwhile, redo the attempt.
      const fresh = matched.identities.find((i) => i.id === matchedIdentity.id);
      if (!fresh || fresh.retiredAt !== null || fresh.emailUniqueKey !== person.email) throw new ContactRetrySignal();
      const merged = await this.mergeIntoExisting(tx, matched.contact, matched.identities, matchedIdentity, person);
      contactId = matched.contact.id;
      outcome = merged.restricted ? 'CONTACT_MATCHED_RESTRICTED' : 'CONTACT_MATCHED';
      applied = merged.applied;
      ignored = merged.ignored;
    } else {
      contactId = await this.createContact(tx, tenantId, person);
      outcome = 'CONTACT_CREATED';
      applied = (['fullName', 'email', 'phone', 'city', 'birthDate'] as const).filter((f) => person[f] !== null);
    }

    await tx.contactInteraction.create({
      data: {
        tenantId,
        contactId,
        kind: input.kind,
        sourceChannel: input.channel,
        sourceEntityType: input.sourceEntityType ?? null,
        sourceEntityId: input.sourceEntityId ?? null,
        outcome,
        appliedFields: applied,
        ignoredFields: ignored,
        requestKey: input.requestKey,
        payloadHash,
        actorUserId: input.actorUserId ?? null,
        declaredSource: input.provenance?.declaredSource ?? null,
        captureBasis: input.provenance?.captureBasis ?? null,
        evidenceKind: input.provenance?.evidenceKind ?? null,
      },
    });

    return {
      status: 'OK',
      outcome,
      contactId,
      replayed: false,
      appliedFields: applied,
      ignoredFields: ignored,
      possibleDuplicateContactIds: person.phone ? await this.findPhoneSharers(tx, tenantId, contactId, person.phone) : [],
    };
  }

  /** Takes the row lock of the contact (serializes concurrent captures) and reloads it, tenant-scoped. */
  private async lockAndLoad(tx: Tx, tenantId: string, contactId: string) {
    await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${contactId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId } });
    if (!contact) return null;
    const identities = await tx.contactIdentity.findMany({ where: { contactId, tenantId } });
    return { contact, identities };
  }

  private async createContact(tx: Tx, tenantId: string, person: NormalizedPerson): Promise<string> {
    const contact = await tx.contact.create({
      data: {
        tenantId,
        fullName: person.fullName,
        fullNameTrust: person.fullName ? 'CAPTURED' : null,
        city: person.city,
        cityTrust: person.city ? 'CAPTURED' : null,
        birthDate: person.birthDate ? calendarDateToDbDate(person.birthDate) : null,
        birthDateTrust: person.birthDate ? 'CAPTURED' : null,
      },
    });
    if (person.email) {
      await tx.contactIdentity.create({
        data: {
          tenantId,
          contactId: contact.id,
          type: 'EMAIL',
          valueNormalized: person.email,
          emailUniqueKey: person.email,
          isPrimary: true,
          primaryKey: 'EMAIL',
        },
      });
    }
    if (person.phone) {
      await tx.contactIdentity.create({
        data: {
          tenantId,
          contactId: contact.id,
          type: 'PHONE',
          valueNormalized: person.phone,
          isPrimary: true,
          primaryKey: 'PHONE',
        },
      });
    }
    return contact.id;
  }

  private async mergeIntoExisting(
    tx: Tx,
    contact: ContactRow,
    identities: IdentityRow[],
    matchedEmailIdentity: IdentityRow,
    person: NormalizedPerson,
  ) {
    // A linked account or a verified identity means the data is anchored to proven ownership: anonymous input must not
    // change it nor attach new identities to it (they would look like they belong to the verified holder).
    const restricted = contact.linkedUserId !== null || identities.some((i) => i.verifiedAt !== null && i.retiredAt === null);
    const applied: ContactPersonField[] = [];
    const ignored: ContactPersonField[] = [];
    const data: Prisma.ContactUpdateInput = {};

    const fill = (field: 'fullName' | 'city', value: string | null) => {
      if (value === null) return;
      const current = contact[field];
      if (current === value) return;
      if (current === null && !restricted) {
        data[field] = value;
        data[`${field}Trust`] = 'CAPTURED';
        applied.push(field);
      } else {
        ignored.push(field);
      }
    };
    fill('fullName', person.fullName);
    fill('city', person.city);
    if (person.birthDate !== null) {
      const current = contact.birthDate ? dbDateToCalendarDate(contact.birthDate) : null;
      if (current !== person.birthDate) {
        if (current === null && !restricted) {
          data.birthDate = calendarDateToDbDate(person.birthDate);
          data.birthDateTrust = 'CAPTURED';
          applied.push('birthDate');
        } else {
          ignored.push('birthDate');
        }
      }
    }
    if (Object.keys(data).length > 0) await tx.contact.update({ where: { id: contact.id }, data });

    if (person.phone !== null) {
      const same = identities.find((i) => i.type === 'PHONE' && i.valueNormalized === person.phone);
      const activePhones = identities.filter((i) => i.type === 'PHONE' && i.retiredAt === null);
      if (same && same.retiredAt === null) {
        await tx.contactIdentity.update({ where: { id: same.id }, data: { lastSeenAt: new Date() } });
      } else if (same || restricted || activePhones.length >= MAX_ACTIVE_PHONE_IDENTITIES) {
        ignored.push('phone');
      } else {
        const first = activePhones.length === 0;
        await tx.contactIdentity.create({
          data: {
            tenantId: contact.tenantId,
            contactId: contact.id,
            type: 'PHONE',
            valueNormalized: person.phone,
            isPrimary: first,
            primaryKey: first ? 'PHONE' : null,
          },
        });
        applied.push('phone');
      }
    }
    await tx.contactIdentity.update({ where: { id: matchedEmailIdentity.id }, data: { lastSeenAt: new Date() } });
    return { restricted, applied, ignored };
  }

  /** Other live contacts of the tenant that share the phone. Informational only: phones never merge contacts. */
  private async findPhoneSharers(tx: Tx, tenantId: string, contactId: string, phone: string): Promise<string[]> {
    const rows = await tx.contactIdentity.findMany({
      where: { tenantId, type: 'PHONE', valueNormalized: phone, retiredAt: null, NOT: { contactId } },
      select: { contactId: true },
      take: 20,
    });
    const ids = [...new Set(rows.map((r) => r.contactId))];
    if (ids.length === 0) return [];
    const live = await tx.contact.findMany({
      where: { tenantId, id: { in: ids }, deletedAt: null, anonymizedAt: null },
      select: { id: true },
      take: 5,
    });
    return live.map((c) => c.id);
  }
}
