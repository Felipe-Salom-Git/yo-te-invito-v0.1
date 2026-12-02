/**
 * Shared fixture of the consent tests (in-memory Prisma, NOT PostgreSQL): two tenants, an ADMIN, a MARKETING staff user,
 * a SCANNER, consumer accounts with linked contacts (verified primary email) and an unlinked, unverified lead.
 */
import { ConsentService } from '../src/modules/consent/consent.service';
import { ConsentTextService } from '../src/modules/consent/consent-text.service';
import { createContactsFakePrisma } from './contacts-fake-prisma.util';

export type Db = ReturnType<typeof createContactsFakePrisma>;
export const VERIFIED = new Date('2026-11-01T10:00:00Z');
let n = 0;
export const key = () => `req-${String(++n).padStart(8, '0')}`;

export function setup(seed = 0) {
  const db = createContactsFakePrisma({ seed });
  db.seed('tenant', { id: 't1' });
  db.seed('tenant', { id: 't2' });
  const user = (id: string, role: string, tenantId = 't1', extra: Record<string, unknown> = {}) =>
    db.seed('user', { id, tenantId, role, email: `${id}@example.com`, emailVerified: VERIFIED, ...extra });
  user('admin', 'ADMIN');
  user('mkt', 'MARKETING');
  user('scan', 'SCANNER');
  user('ana', 'USER');
  user('bob', 'USER');
  user('other-admin', 'ADMIN', 't2');
  user('other-ana', 'USER', 't2');
  db.seed('marketingStaffAccount', { id: 'msa1', userId: 'mkt' });

  // Ana's contact: linked account, verified primary email. Bob's contact: same shape (another person).
  const mk = (contactId: string, userId: string | null, identityId: string, email: string, verified: boolean, tenantId = 't1') => {
    db.seed('contact', {
      id: contactId, tenantId, fullName: 'Ana Pérez', fullNameTrust: 'ACCOUNT', birthDate: new Date('1990-05-10T00:00:00Z'), birthDateTrust: 'ACCOUNT',
      ...(userId ? { linkedUserId: userId, linkedAt: VERIFIED, linkMethod: 'VERIFIED_EMAIL' } : {}),
    });
    db.seed('contactIdentity', {
      id: identityId, tenantId, contactId, type: 'EMAIL', valueNormalized: email, emailUniqueKey: email, isPrimary: true, primaryKey: 'EMAIL',
      ...(verified ? { verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' } : {}),
    });
  };
  mk('c-ana', 'ana', 'i-ana', 'ana@example.com', true);
  mk('c-bob', 'bob', 'i-bob', 'bob@example.com', true);
  mk('c-lead', null, 'i-lead', 'lead@example.com', false);
  mk('c-other', 'other-ana', 'i-other', 'ana@example.com', true, 't2');
  db.seed('contactIdentity', { id: 'p-ana', tenantId: 't1', contactId: 'c-ana', type: 'PHONE', valueNormalized: '+5491155550000', isPrimary: true, primaryKey: 'PHONE' });

  const consent = new ConsentService(db.prisma as never);
  const text = new ConsentTextService(db.prisma as never);
  return { db, consent, text };
}

export const events = (db: Db) => db.rows('commercialConsentEvent').sort((a, b) => a.streamSeq - b.streamSeq);
export const stream = (db: Db, contactId: string) => events(db).filter((e) => e.contactId === contactId && e.channel === 'EMAIL');

export async function withText(s: ReturnType<typeof setup>) {
  const v1 = await s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'Acepto recibir promociones por email de Yo Te Invito.', actorUserId: 'admin' });
  return v1;
}

export const req = (textVersionId: string, over: Record<string, unknown> = {}) => ({
  tenantId: 't1', contactId: 'c-ana', channel: 'EMAIL', sourceChannel: 'ACCOUNT_PROFILE', requestKey: key(), textVersionId, ...over,
});
export const grant = (textVersionId: string, over: Record<string, unknown> = {}) => ({
  tenantId: 't1', contactId: 'c-ana', channel: 'EMAIL', sourceChannel: 'ACCOUNT_PROFILE', requestKey: key(), textVersionId,
  proof: 'ACCOUNT_SESSION', actorUserId: 'ana', ...over,
});
export const base = (over: Record<string, unknown> = {}) => ({ tenantId: 't1', contactId: 'c-ana', channel: 'EMAIL', sourceChannel: 'ACCOUNT_PROFILE', requestKey: key(), ...over });

