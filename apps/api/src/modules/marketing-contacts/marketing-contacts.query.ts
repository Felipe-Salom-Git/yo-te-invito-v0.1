import type { Prisma } from '@prisma/client';
import {
  birthDateBoundsForAgeRange,
  calendarDateToDbDate,
  type CalendarDate,
  type ConsentChannel,
  type ContactFilters,
  EXTERNAL_CAPTURE_CHANNELS,
} from '@yo-te-invito/shared';

/**
 * M4-S2 — Pure builders of the SQL part of the contact filters (D-MKT-36, D-MKT-37). Everything is scoped by `tenantId` and
 * excludes deleted/anonymized contacts: they never reach a commercial listing.
 */

/** Argentina (UTC−3, no DST): calendar dates of the filters are local days. */
function startOfLocalDay(date: CalendarDate): Date {
  return new Date(`${date}T00:00:00-03:00`);
}
function startOfNextLocalDay(date: CalendarDate): Date {
  return new Date(startOfLocalDay(date).getTime() + 86_400_000);
}

/**
 * Event precondition of the consent/eligibility filters. Only NECESSARY conditions are used (D-MKT-36):
 * - effective GRANTED / eligible  ⇒ a GRANTED event exists for the channel;
 * - effective REVOKED             ⇒ a REVOKED event exists;
 * - effective SUPPRESSED          ⇒ a SUPPRESSED event exists.
 * Negative or open filters (NONE, PENDING, LEGACY_UNVERIFIED, eligible=false) have NO precondition.
 */
export function consentEventPrecondition(f: ContactFilters): { channel: ConsentChannel; action: 'GRANTED' | 'REVOKED' | 'SUPPRESSED' } | null {
  const channel = f.consentChannel ?? 'EMAIL';
  if (f.eligibleWhatsapp === true) return { channel: 'WHATSAPP', action: 'GRANTED' };
  if (f.eligibleEmail === true) return { channel: 'EMAIL', action: 'GRANTED' };
  if (f.consentStatus === 'GRANTED') return { channel, action: 'GRANTED' };
  if (f.consentStatus === 'REVOKED') return { channel, action: 'REVOKED' };
  if (f.consentStatus === 'SUPPRESSED') return { channel, action: 'SUPPRESSED' };
  return null;
}

export function buildContactWhere(tenantId: string, f: ContactFilters, today: CalendarDate, now: Date = new Date()): Prisma.ContactWhereInput {
  const and: Prisma.ContactWhereInput[] = [];
  const where: Prisma.ContactWhereInput = { tenantId, deletedAt: null, anonymizedAt: null, AND: and };

  if (f.name) where.fullName = { contains: f.name, mode: 'insensitive' };
  if (f.city) where.city = { contains: f.city, mode: 'insensitive' };
  if (f.account === 'REGISTERED') where.linkedUserId = { not: null };
  if (f.account === 'NO_ACCOUNT') where.linkedUserId = null;
  addPopulationAndConfirmation(f, where, and, now);

  if (f.createdFrom || f.createdTo) {
    where.createdAt = {
      ...(f.createdFrom ? { gte: startOfLocalDay(f.createdFrom) } : {}),
      ...(f.createdTo ? { lt: startOfNextLocalDay(f.createdTo) } : {}),
    };
  }

  if (f.ageMin !== undefined || f.ageMax !== undefined) {
    const bounds = birthDateBoundsForAgeRange(f.ageMin, f.ageMax, today);
    where.birthDate = {
      not: null,
      ...(bounds.lte ? { lte: calendarDateToDbDate(bounds.lte) } : {}),
      ...(bounds.gt ? { gt: calendarDateToDbDate(bounds.gt) } : {}),
    };
  }

  // Email / phone: exact or PREFIX of the normalized value among the active identities (no `contains`, no extension).
  if (f.email) and.push({ identities: { some: { type: 'EMAIL', retiredAt: null, anonymizedAt: null, valueNormalized: { startsWith: f.email } } } });
  if (f.phone) and.push({ identities: { some: { type: 'PHONE', retiredAt: null, anonymizedAt: null, valueNormalized: { startsWith: f.phone } } } });

  const primaryVerified: Prisma.ContactIdentityWhereInput = { type: 'EMAIL', isPrimary: true, retiredAt: null, verifiedAt: { not: null } };
  if (f.verification === 'VERIFIED') and.push({ identities: { some: primaryVerified } });
  if (f.verification === 'UNVERIFIED') and.push({ identities: { none: primaryVerified } });

  if ((f.birthMonth !== undefined || f.upcomingBirthdayDays !== undefined) && !where.birthDate) where.birthDate = { not: null };

  const pre = consentEventPrecondition(f);
  if (pre) and.push({ commercialConsentEvents: { some: { channel: pre.channel, action: pre.action } } });

  if (and.length === 0) delete where.AND;
  return where;
}

export function buildOrderBy(sort: 'createdAt' | 'fullName' | 'birthDate', direction: 'asc' | 'desc'): Prisma.ContactOrderByWithRelationInput[] {
  // Deterministic: `id` breaks ties so a page never repeats or skips a row.
  return [{ [sort]: direction } as Prisma.ContactOrderByWithRelationInput, { id: 'asc' }];
}

/** Local-day bounds of the «last interaction» filter, applied to the in-memory maximum of `occurredAt`. */
export function lastInteractionInRange(last: Date | null, f: ContactFilters): boolean {
  if (!f.lastInteractionFrom && !f.lastInteractionTo) return true;
  if (!last) return false;
  if (f.lastInteractionFrom && last < startOfLocalDay(f.lastInteractionFrom)) return false;
  if (f.lastInteractionTo && last >= startOfNextLocalDay(f.lastInteractionTo)) return false;
  return true;
}

const EXTERNAL_CAPTURE: Prisma.ContactInteractionWhereInput = { sourceChannel: { in: [...EXTERNAL_CAPTURE_CHANNELS] } };

/**
 * M5.3 (D-MKT-72…74) — Population, declared source and confirmation state. Only NECESSARY SQL preconditions (CONVERTED also needs the
 * date comparison, done in memory by the service); the request-based confirmation is evaluated with the SERVER clock.
 */
function addPopulationAndConfirmation(f: ContactFilters, where: Prisma.ContactWhereInput, and: Prisma.ContactWhereInput[], now: Date): void {
  if (f.population === 'REGISTERED') where.linkedUserId = { not: null };
  if (f.population === 'EXTERNAL') {
    where.linkedUserId = null;
    and.push({ interactions: { some: EXTERNAL_CAPTURE } });
  }
  if (f.population === 'CONVERTED') {
    where.linkedUserId = { not: null };
    and.push({ interactions: { some: EXTERNAL_CAPTURE } });
  }
  if (f.declaredSource) and.push({ interactions: { some: { declaredSource: f.declaredSource } } });

  const live: Prisma.ContactConfirmationRequestWhereInput = { status: 'PENDING', expiresAt: { gt: now } };
  const confirmed: Prisma.ContactConfirmationRequestWhereInput = { status: 'CONFIRMED' };
  if (f.confirmation === 'PENDING') and.push({ confirmationRequests: { some: live } });
  if (f.confirmation === 'CONFIRMED') and.push({ confirmationRequests: { some: confirmed } });
  if (f.confirmation === 'NOT_REQUESTED') and.push({ confirmationRequests: { none: {} } });
  if (f.confirmation === 'EXPIRED') {
    // Requests exist, none is live and none was confirmed (mirrors deriveConfirmation in contact-population.util.ts).
    and.push({ confirmationRequests: { some: {} } }, { confirmationRequests: { none: live } }, { confirmationRequests: { none: confirmed } });
  }
}
