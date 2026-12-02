import { Injectable } from '@nestjs/common';
import {
  PROFILE_REMINDER_SNOOZE_DAYS,
  calculateAge,
  validateBirthDate,
  type ConsumerProfileFieldName,
  type ProfileCompletionStatus,
} from '@yo-te-invito/shared';
import { normalizePhone } from '@yo-te-invito/shared/phone';
import { CONSUMER_DEFAULT_PHONE_COUNTRY } from '@yo-te-invito/shared/consumer-profile';
import { PrismaService } from '../../prisma/prisma.service';
import { readAccountPreferences } from '../contacts/contacts.util';
import type { ConsumerAccount } from './consumer-context.service';

const DAY_MS = 24 * 60 * 60 * 1000;
export const SNOOZE_KEY = 'profileReminderSnoozedUntil';

function readSnooze(preferences: unknown): Date | null {
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return null;
  const raw = (preferences as Record<string, unknown>)[SNOOZE_KEY];
  if (typeof raw !== 'string') return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * M3-S4 (D-MKT-25) — "Completá tu perfil": which personal fields are pending, the percentage, the age and the reminder.
 * Pure derivation from `User` (source of truth): nothing about the age is stored and the COMMERCIAL CONSENT IS NOT PART of the
 * percentage (a user who declines communications can have a complete profile). It never blocks, suspends or restricts accounts.
 */
@Injectable()
export class ProfileCompletionService {
  constructor(private readonly prisma: PrismaService) {}

  getStatus(account: ConsumerAccount, now: Date = new Date()): ProfileCompletionStatus {
    const prefs = readAccountPreferences(account.preferences);
    const complete: Record<ConsumerProfileFieldName, boolean> = {
      firstName: account.firstName.trim() !== '',
      lastName: account.lastName.trim() !== '',
      phone: Boolean(account.phone) && normalizePhone(account.phone, CONSUMER_DEFAULT_PHONE_COUNTRY).ok,
      city: Boolean(prefs.city && prefs.city.trim().length >= 2),
      dateOfBirth: prefs.dateOfBirth !== null && validateBirthDate(prefs.dateOfBirth).ok,
    };
    const fields = (Object.keys(complete) as ConsumerProfileFieldName[]).map((field) => ({ field, complete: complete[field] }));
    const missing = fields.filter((f) => !f.complete).map((f) => f.field);
    const snoozed = readSnooze(account.preferences);
    const snoozeActive = snoozed !== null && snoozed.getTime() > now.getTime();
    return {
      percent: Math.round((100 * (fields.length - missing.length)) / fields.length),
      complete: missing.length === 0,
      fields,
      missing,
      age: calculateAge(prefs.dateOfBirth),
      reminder: { visible: missing.length > 0 && !snoozeActive, snoozedUntil: snoozeActive ? (snoozed as Date).toISOString() : null },
    };
  }

  /** "Ahora no": postpones the reminder for seven days. Only that key of `preferences` changes. */
  async snooze(account: ConsumerAccount, now: Date = new Date()): Promise<{ snoozedUntil: string }> {
    const until = new Date(now.getTime() + PROFILE_REMINDER_SNOOZE_DAYS * DAY_MS);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${account.id} FOR UPDATE`;
      const user = await tx.user.findFirst({ where: { id: account.id, tenantId: account.tenantId }, select: { preferences: true } });
      const prev = user?.preferences && typeof user.preferences === 'object' && !Array.isArray(user.preferences) ? (user.preferences as Record<string, unknown>) : {};
      await tx.user.update({ where: { id: account.id }, data: { preferences: { ...prev, [SNOOZE_KEY]: until.toISOString() } } });
    });
    return { snoozedUntil: until.toISOString() };
  }
}
