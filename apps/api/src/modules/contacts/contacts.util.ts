import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  CONTACT_CITY_MAX,
  CONTACT_FULL_NAME_MAX,
  normalizeEmail,
  validateBirthDate,
  type ContactAccountIneligibleReason,
  type ContactErrorCode,
  type ContactPersonField,
  type ContactPersonInput,
} from '@yo-te-invito/shared';
import { normalizePhone } from '@yo-te-invito/shared/phone';

/**
 * M2 — Pure helpers of the contact services (no database). / Utilidades puras de los servicios de contactos.
 */

/** Domain error with a stable code. Never carries personal data in its message, only field names. */
export class ContactDomainError extends Error {
  constructor(
    readonly code: ContactErrorCode,
    message: string,
    readonly fields: readonly string[] = [],
  ) {
    super(message);
    this.name = 'ContactDomainError';
  }
}

/** Person data after normalization. `null` = absent. */
export interface NormalizedPerson {
  fullName: string | null;
  email: string | null;
  /** E.164. */
  phone: string | null;
  city: string | null;
  /** `YYYY-MM-DD`. */
  birthDate: string | null;
}

function cleanText(value: string | null | undefined, max: number, field: string): string | null {
  if (value === null || value === undefined) return null;
  // Collapse whitespace and drop control characters; keeps accents and any script.
  // eslint-disable-next-line no-control-regex
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned === '') return null;
  if (cleaned.length > max) throw new ContactDomainError('INVALID_INPUT', `${field} is too long`, [field]);
  return cleaned;
}

/**
 * Normalizes and validates a person. An invalid value is REJECTED (never silently dropped): the caller must fix it.
 * A national-format phone without `defaultPhoneCountry` is rejected too (the country is never guessed).
 */
export function normalizePerson(
  person: ContactPersonInput,
  defaultPhoneCountry?: string | null,
  referenceDate?: string | Date,
): NormalizedPerson {
  const invalid: ContactPersonField[] = [];
  const fullName = cleanText(person.fullName, CONTACT_FULL_NAME_MAX, 'fullName');
  const city = cleanText(person.city, CONTACT_CITY_MAX, 'city');

  let email: string | null = null;
  if (typeof person.email === 'string' && person.email.trim() !== '') {
    email = normalizeEmail(person.email);
    if (!email) invalid.push('email');
  }

  let phone: string | null = null;
  if (typeof person.phone === 'string' && person.phone.trim() !== '') {
    const result = normalizePhone(person.phone, defaultPhoneCountry);
    if (result.ok) phone = result.e164;
    else invalid.push('phone');
  }

  let birthDate: string | null = null;
  if (typeof person.birthDate === 'string' && person.birthDate.trim() !== '') {
    const result = validateBirthDate(person.birthDate.trim(), referenceDate);
    if (result.ok) birthDate = result.value;
    else invalid.push('birthDate');
  }

  if (invalid.length > 0) throw new ContactDomainError('INVALID_INPUT', 'Invalid contact fields', invalid);
  if (!email && !phone) throw new ContactDomainError('INVALID_INPUT', 'An email or a phone is required', ['person']);
  return { fullName, email, phone, city, birthDate };
}

/** Stable digest of what a request asks for; lets a repeated `requestKey` be a replay or a conflict. */
export function computePayloadHash(parts: Array<string | null | undefined>): string {
  return createHash('sha256')
    .update(JSON.stringify(parts.map((p) => p ?? null)))
    .digest('hex');
}

/** Thrown inside a transaction when a row read before taking the lock changed meanwhile: the whole attempt is redone. */
export class ContactRetrySignal extends Error {
  constructor() {
    super('Contact state changed concurrently; retrying');
    this.name = 'ContactRetrySignal';
  }
}

/** A concurrent writer won a unique key, or the state read before locking is stale: safe to re-evaluate from scratch. */
export function isRetryable(error: unknown): boolean {
  return error instanceof ContactRetrySignal || isUniqueViolation(error);
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** Roles that are never consumers: they cannot be linked to a commercial contact (D-MKT-8, D-MKT-14). */
export const CONTACT_EXCLUDED_ROLES: readonly string[] = ['MARKETING', 'SCANNER'];

export interface AccountForEligibility {
  status: string;
  deletedAt: Date | null;
  role: string;
  email: string | null;
  emailVerified: Date | null;
}

/**
 * A `User` may be linked to a contact only with evidence of ownership of the email (`emailVerified`), an active
 * account of a consumer role, and no staff / scanner technical account behind it.
 */
export function evaluateAccountEligibility(
  user: AccountForEligibility,
  flags: { hasMarketingStaffAccount: boolean; hasScannerAccount: boolean },
): { ok: true; email: string; verifiedAt: Date } | { ok: false; reason: ContactAccountIneligibleReason } {
  if (user.status !== 'ACTIVE' || user.deletedAt) return { ok: false, reason: 'USER_INACTIVE' };
  if (CONTACT_EXCLUDED_ROLES.includes(user.role) || flags.hasScannerAccount) return { ok: false, reason: 'ROLE_EXCLUDED' };
  if (flags.hasMarketingStaffAccount) return { ok: false, reason: 'STAFF_ACCOUNT' };
  if (!user.email || user.email.trim() === '') return { ok: false, reason: 'EMAIL_MISSING' };
  const email = normalizeEmail(user.email);
  if (!email) return { ok: false, reason: 'EMAIL_INVALID' };
  if (!user.emailVerified) return { ok: false, reason: 'EMAIL_NOT_VERIFIED' };
  return { ok: true, email, verifiedAt: user.emailVerified };
}

/** Reads the personal data an account keeps inside `User.preferences` (city, dateOfBirth); tolerant of bad shapes. */
export function readAccountPreferences(preferences: unknown): { city: string | null; dateOfBirth: string | null } {
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
    return { city: null, dateOfBirth: null };
  }
  const p = preferences as Record<string, unknown>;
  return {
    city: typeof p.city === 'string' ? p.city : null,
    dateOfBirth: typeof p.dateOfBirth === 'string' ? p.dateOfBirth : null,
  };
}

/** Builds the `fullName` of an account from its mandatory first and last name. */
export function accountFullName(firstName: string, lastName: string): string | null {
  return cleanText(`${firstName ?? ''} ${lastName ?? ''}`, CONTACT_FULL_NAME_MAX, 'fullName');
}
