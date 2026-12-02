import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CONTACT_ACCOUNT_CHANNEL,
  CONTACT_LINK_METHOD_VERIFIED_ACCOUNT_EMAIL,
  MAX_ACTIVE_PHONE_IDENTITIES,
  calendarDateToDbDate,
  contactAccountSyncInputSchema,
  dbDateToCalendarDate,
  validateBirthDate,
  type ContactAccountOutcome,
  type ContactAccountSyncInput,
  type ContactAccountSyncResult,
  type ContactPersonField,
} from '@yo-te-invito/shared';
import { normalizePhone } from '@yo-te-invito/shared/phone';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ContactDomainError,
  accountFullName,
  computePayloadHash,
  evaluateAccountEligibility,
  ContactRetrySignal,
  isRetryable,
  readAccountPreferences,
} from './contacts.util';

const MAX_ATTEMPTS = 3;

/** Hash of the personal data of an account that feeds the contact (never logged, never stored). */
export function accountFingerprint(user: { firstName: string; lastName: string; phone: string | null; preferences: unknown }): string {
  const prefs = readAccountPreferences(user.preferences);
  return computePayloadHash([user.firstName, user.lastName, user.phone, prefs.city, prefs.dateOfBirth]);
}

type Tx = Prisma.TransactionClient;
type ContactRow = NonNullable<Awaited<ReturnType<Tx['contact']['findFirst']>>>;
type IdentityRow = NonNullable<Awaited<ReturnType<Tx['contactIdentity']['findFirst']>>>;

interface AccountData {
  fullName: string | null;
  city: string | null;
  birthDate: string | null;
  phone: string | null;
}

/**
 * M2-S4 — Secure `User` ↔ `Contact` link and sync (D-MKT-14). INTERNAL service: nothing calls it in M2
 * (registration will, in M3); it never runs as a backfill and never touches `auth/`.
 * Vinculación segura y sincronización; ningún flujo la invoca en M2 y nunca se ejecuta como backfill.
 *
 * Ownership evidence: the account email must be verified (`User.emailVerified`) and is the contact's email identity.
 * Excluded: MARKETING, SCANNER, any `MarketingStaffAccount` / `ScannerAccount`, inactive or deleted accounts.
 * No merge ever happens: a conflicting contact makes the call a no-op that reports the conflict.
 * Precedence: data coming from the verified account (`ACCOUNT`) overrides anonymous captures (`CAPTURED`);
 * an empty value in the account never erases what the contact already has.
 */
@Injectable()
export class ContactsLinkService {
  constructor(private readonly prisma: PrismaService) {}

  async syncFromAccount(rawInput: unknown): Promise<ContactAccountSyncResult> {
    const parsed = contactAccountSyncInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? 'input')))];
      throw new ContactDomainError('INVALID_INPUT', 'Invalid account sync input', fields);
    }
    const input = parsed.data;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.$transaction((tx) => this.syncInTransaction(tx, input));
      } catch (error) {
        if (isRetryable(error) && attempt < MAX_ATTEMPTS) continue;
        if (isRetryable(error)) {
          throw new ContactDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent sync did not settle');
        }
        throw error;
      }
    }
    throw new ContactDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent sync did not settle');
  }

  private async syncInTransaction(tx: Tx, input: ContactAccountSyncInput): Promise<ContactAccountSyncResult> {
    const { tenantId, userId } = input;
    const tenant = await tx.tenant.findFirst({ where: { id: tenantId, isActive: true, deletedAt: null }, select: { id: true } });
    if (!tenant) throw new ContactDomainError('TENANT_NOT_FOUND', 'Tenant not found or inactive');

    const payloadHash = computePayloadHash(['ACCOUNT_SYNC', userId]);
    const prior = await tx.contactInteraction.findFirst({
      where: { tenantId, sourceChannel: CONTACT_ACCOUNT_CHANNEL, requestKey: input.requestKey },
    });
    if (prior) {
      if (prior.payloadHash === payloadHash) {
        return {
          status: 'OK',
          outcome: prior.outcome as ContactAccountOutcome,
          contactId: prior.contactId,
          changed: false,
          appliedFields: prior.appliedFields as ContactPersonField[],
          ignoredFields: prior.ignoredFields as ContactPersonField[],
        };
      }
      throw new ContactDomainError('IDEMPOTENCY_CONFLICT', 'The requestKey was already used with a different payload');
    }

    // The user is looked up WITH the tenant: an account of another tenant is simply "not found".
    const user = await tx.user.findFirst({
      where: { id: userId, tenantId },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        firstName: true,
        lastName: true,
        phone: true,
        role: true,
        status: true,
        deletedAt: true,
        preferences: true,
      },
    });
    if (!user) return { status: 'NOT_ELIGIBLE', reason: 'USER_NOT_FOUND' };
    const [staff, scanner] = await Promise.all([
      tx.marketingStaffAccount.findFirst({ where: { userId }, select: { id: true } }),
      tx.scannerAccount.findFirst({ where: { scannerUserId: userId }, select: { id: true } }),
    ]);
    const eligibility = evaluateAccountEligibility(user, {
      hasMarketingStaffAccount: staff !== null,
      hasScannerAccount: scanner !== null,
    });
    if (!eligibility.ok) return { status: 'NOT_ELIGIBLE', reason: eligibility.reason };

    const ignored: ContactPersonField[] = [];
    const account = this.readAccountData(user, input.defaultPhoneCountry, ignored);
    // M3 (D-MKT-30): fingerprint of the account data read BEFORE the contact lock; re-checked AFTER it (see assertAccountUnchanged).
    const fingerprint = accountFingerprint(user);

    // Resolve: first the contact already linked to this user, then the one owning the verified email.
    const linkedRef = await tx.contact.findFirst({ where: { tenantId, linkedUserId: userId }, select: { id: true } });
    const emailIdentity = await tx.contactIdentity.findFirst({ where: { tenantId, emailUniqueKey: eligibility.email } });

    if (linkedRef) {
      const locked = await this.lockAndLoad(tx, tenantId, linkedRef.id);
      if (!locked || locked.contact.linkedUserId !== userId) return { status: 'CONFLICT', reason: 'CONTACT_LINKED_TO_OTHER_USER' };
      await this.assertAccountUnchanged(tx, userId, fingerprint);
      if (locked.contact.deletedAt || locked.contact.anonymizedAt) return { status: 'BLOCKED_CONTACT_UNAVAILABLE' };
      if (emailIdentity && emailIdentity.contactId !== locked.contact.id) {
        return { status: 'CONFLICT', reason: 'EMAIL_OWNED_BY_OTHER_CONTACT' };
      }
      const applied: ContactPersonField[] = [];
      const own = locked.identities.find((i) => i.id === emailIdentity?.id);
      if (emailIdentity && (!own || own.retiredAt !== null || own.emailUniqueKey !== eligibility.email)) throw new ContactRetrySignal();
      if (!own) await this.replaceVerifiedEmail(tx, locked.contact, locked.identities, eligibility.email, eligibility.verifiedAt, applied);
      else if (!own.verifiedAt) await this.verifyEmail(tx, own, eligibility.verifiedAt, applied);
      await this.applyAccountData(tx, locked.contact, locked.identities, account, applied);
      return this.finish(tx, input, locked.contact.id, 'ACCOUNT_SYNC', 'ACCOUNT_SYNCED', payloadHash, applied, ignored);
    }

    if (emailIdentity) {
      const locked = await this.lockAndLoad(tx, tenantId, emailIdentity.contactId);
      if (!locked || locked.contact.deletedAt || locked.contact.anonymizedAt) return { status: 'BLOCKED_CONTACT_UNAVAILABLE' };
      await this.assertAccountUnchanged(tx, userId, fingerprint);
      const own = locked.identities.find((i) => i.id === emailIdentity.id);
      if (!own || own.retiredAt !== null || own.emailUniqueKey !== eligibility.email) throw new ContactRetrySignal();
      if (locked.contact.linkedUserId === userId) {
        // A concurrent sync of the same user linked it first: continue as a plain sync of the already-linked contact.
        const applied: ContactPersonField[] = [];
        if (!own.verifiedAt) await this.verifyEmail(tx, own, eligibility.verifiedAt, applied);
        await this.applyAccountData(tx, locked.contact, locked.identities, account, applied);
        return this.finish(tx, input, locked.contact.id, 'ACCOUNT_SYNC', 'ACCOUNT_SYNCED', payloadHash, applied, ignored);
      }
      if (locked.contact.linkedUserId !== null) return { status: 'CONFLICT', reason: 'CONTACT_LINKED_TO_OTHER_USER' };
      await tx.contact.update({
        where: { id: locked.contact.id },
        data: {
          linkedUserId: userId,
          linkedAt: new Date(),
          linkMethod: CONTACT_LINK_METHOD_VERIFIED_ACCOUNT_EMAIL,
        },
      });
      const applied: ContactPersonField[] = [];
      await this.verifyEmail(tx, own, eligibility.verifiedAt, applied);
      await this.applyAccountData(tx, locked.contact, locked.identities, account, applied);
      return this.finish(tx, input, locked.contact.id, 'ACCOUNT_LINK', 'ACCOUNT_LINKED', payloadHash, applied, ignored);
    }

    // No contact yet: create it already linked, with the account's verified email and data (ACCOUNT trust).
    const contact = await tx.contact.create({
      data: {
        tenantId,
        linkedUserId: userId,
        linkedAt: new Date(),
        linkMethod: CONTACT_LINK_METHOD_VERIFIED_ACCOUNT_EMAIL,
      },
    });
    await tx.contactIdentity.create({
      data: {
        tenantId,
        contactId: contact.id,
        type: 'EMAIL',
        valueNormalized: eligibility.email,
        emailUniqueKey: eligibility.email,
        isPrimary: true,
        primaryKey: 'EMAIL',
        verifiedAt: eligibility.verifiedAt,
        verifiedVia: 'ACCOUNT_EMAIL',
      },
    });
    const applied: ContactPersonField[] = ['email'];
    await this.applyAccountData(tx, contact, [], account, applied);
    return this.finish(tx, input, contact.id, 'ACCOUNT_LINK', 'ACCOUNT_LINKED', payloadHash, applied, ignored);
  }

  /**
   * M3 (D-MKT-30): the account is read before the contact is locked. If it changed meanwhile (a newer edit committed), this
   * attempt holds STALE data and must not overwrite the contact: it is redone and reads the newer version.
   * Una sincronización con datos viejos nunca pisa una más nueva.
   */
  private async assertAccountUnchanged(tx: Tx, userId: string, fingerprint: string) {
    const fresh = await tx.user.findFirst({ where: { id: userId }, select: { firstName: true, lastName: true, phone: true, preferences: true } });
    if (!fresh || accountFingerprint(fresh) !== fingerprint) throw new ContactRetrySignal();
  }

  private readAccountData(
    user: { firstName: string; lastName: string; phone: string | null; preferences: unknown },
    country: string | null | undefined,
    ignored: ContactPersonField[],
  ): AccountData {
    const prefs = readAccountPreferences(user.preferences);
    const city = prefs.city && prefs.city.trim() !== '' ? prefs.city.replace(/\s+/g, ' ').trim().slice(0, 120) : null;
    let birthDate: string | null = null;
    if (prefs.dateOfBirth) {
      const v = validateBirthDate(prefs.dateOfBirth);
      if (v.ok) birthDate = v.value;
      else ignored.push('birthDate');
    }
    let phone: string | null = null;
    if (user.phone && user.phone.trim() !== '') {
      const p = normalizePhone(user.phone, country);
      if (p.ok) phone = p.e164;
      else ignored.push('phone');
    }
    return { fullName: accountFullName(user.firstName, user.lastName), city, birthDate, phone };
  }

  private async lockAndLoad(tx: Tx, tenantId: string, contactId: string) {
    await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${contactId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId } });
    if (!contact) return null;
    const identities = await tx.contactIdentity.findMany({ where: { contactId, tenantId } });
    return { contact, identities };
  }

  private async verifyEmail(tx: Tx, identity: IdentityRow, verifiedAt: Date, applied: ContactPersonField[]) {
    if (identity.verifiedAt && identity.retiredAt === null) return;
    await tx.contactIdentity.update({
      where: { id: identity.id },
      data: { verifiedAt, verifiedVia: 'ACCOUNT_EMAIL', lastSeenAt: new Date() },
    });
    applied.push('email');
  }

  /** The verified account email changed: retire the previous account-verified email, add the new one as primary. */
  private async replaceVerifiedEmail(
    tx: Tx,
    contact: ContactRow,
    identities: IdentityRow[],
    email: string,
    verifiedAt: Date,
    applied: ContactPersonField[],
  ) {
    for (const old of identities.filter((i) => i.type === 'EMAIL' && i.verifiedAt !== null && i.retiredAt === null)) {
      await tx.contactIdentity.update({
        where: { id: old.id },
        data: { retiredAt: new Date(), emailUniqueKey: null, isPrimary: false, primaryKey: null },
      });
    }
    const primaryTaken = identities.some(
      (i) => i.type === 'EMAIL' && i.isPrimary && i.retiredAt === null && i.verifiedAt === null,
    );
    await tx.contactIdentity.create({
      data: {
        tenantId: contact.tenantId,
        contactId: contact.id,
        type: 'EMAIL',
        valueNormalized: email,
        emailUniqueKey: email,
        isPrimary: !primaryTaken,
        primaryKey: primaryTaken ? null : 'EMAIL',
        verifiedAt,
        verifiedVia: 'ACCOUNT_EMAIL',
      },
    });
    applied.push('email');
  }

  /** Account data wins over anonymous captures; an empty account value never erases an existing one. */
  private async applyAccountData(
    tx: Tx,
    contact: ContactRow,
    identities: IdentityRow[],
    account: AccountData,
    applied: ContactPersonField[],
  ) {
    const data: Prisma.ContactUpdateInput = {};
    if (account.fullName && (contact.fullName !== account.fullName || contact.fullNameTrust !== 'ACCOUNT')) {
      data.fullName = account.fullName;
      data.fullNameTrust = 'ACCOUNT';
      applied.push('fullName');
    }
    if (account.city && (contact.city !== account.city || contact.cityTrust !== 'ACCOUNT')) {
      data.city = account.city;
      data.cityTrust = 'ACCOUNT';
      applied.push('city');
    }
    if (account.birthDate) {
      const current = contact.birthDate ? dbDateToCalendarDate(contact.birthDate) : null;
      if (current !== account.birthDate || contact.birthDateTrust !== 'ACCOUNT') {
        data.birthDate = calendarDateToDbDate(account.birthDate);
        data.birthDateTrust = 'ACCOUNT';
        applied.push('birthDate');
      }
    }
    if (Object.keys(data).length > 0) await tx.contact.update({ where: { id: contact.id }, data });

    if (account.phone) {
      const same = identities.find((i) => i.type === 'PHONE' && i.valueNormalized === account.phone);
      const active = identities.filter((i) => i.type === 'PHONE' && i.retiredAt === null);
      if (same && same.retiredAt === null) return;
      if (active.length >= MAX_ACTIVE_PHONE_IDENTITIES) return;
      const first = active.length === 0;
      if (same) {
        await tx.contactIdentity.update({
          where: { id: same.id },
          data: { retiredAt: null, isPrimary: first, primaryKey: first ? 'PHONE' : null, lastSeenAt: new Date() },
        });
      } else {
        await tx.contactIdentity.create({
          data: {
            tenantId: contact.tenantId,
            contactId: contact.id,
            type: 'PHONE',
            valueNormalized: account.phone,
            isPrimary: first,
            primaryKey: first ? 'PHONE' : null,
          },
        });
      }
      applied.push('phone');
    }
  }

  private async finish(
    tx: Tx,
    input: ContactAccountSyncInput,
    contactId: string,
    kind: 'ACCOUNT_LINK' | 'ACCOUNT_SYNC',
    outcome: ContactAccountOutcome,
    payloadHash: string,
    applied: ContactPersonField[],
    ignored: ContactPersonField[],
  ): Promise<ContactAccountSyncResult> {
    const changed = applied.length > 0 || kind === 'ACCOUNT_LINK';
    // Nothing changed → nothing is recorded (the history is not flooded by repeated no-op syncs).
    if (changed) {
      await tx.contactInteraction.create({
        data: {
          tenantId: input.tenantId,
          contactId,
          kind,
          sourceChannel: CONTACT_ACCOUNT_CHANNEL,
          sourceEntityType: 'User',
          sourceEntityId: input.userId,
          outcome,
          appliedFields: applied,
          ignoredFields: ignored,
          requestKey: input.requestKey,
          payloadHash,
          actorUserId: input.userId,
        },
      });
    }
    return { status: 'OK', outcome, contactId, changed, appliedFields: applied, ignoredFields: ignored };
  }
}
