/**
 * M2.1-S2 — Static checks of the consent ledger schema and its migration (no DB; nothing is executed against PostgreSQL).
 * Run: pnpm --filter api run test:consent-schema
 *
 * The real SQL behaviour (CHECK, triggers, FKs) is NOT verified here: it is an item of
 * docs/audits/M2_1_QA_STAGING_CHECKLIST.md.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const root = join(__dirname, '..', 'prisma');
const schema = readFileSync(join(root, 'schema.prisma'), 'utf8');
const migDir = '20261202150000_commercial_consent_ledger';
const sql = readFileSync(join(root, 'migrations', migDir, 'migration.sql'), 'utf8');

function modelBlock(name: string): string {
  const m = schema.match(new RegExp(`^model ${name} \\{[\\s\\S]*?^\\}`, 'm'));
  if (!m) throw new Error(`model ${name} not found`);
  return m[0];
}
function enumBlock(name: string): string {
  const m = schema.match(new RegExp(`^enum ${name} \\{[\\s\\S]*?^\\}`, 'm'));
  if (!m) throw new Error(`enum ${name} not found`);
  return m[0];
}
const event = modelBlock('CommercialConsentEvent');
const text = modelBlock('ConsentTextVersion');
const identity = modelBlock('ContactIdentity');

// --- Migration ordering and additivity ---
const names = readdirSync(join(root, 'migrations')).filter((n) => /^\d{14}_/.test(n)).sort();
assert(names.includes(migDir), 'the consent ledger migration exists');
assert(names.indexOf(migDir) === names.indexOf('20261202140000_contact_base') + 1, 'it directly follows the contacts migration');
const topLevel = sql
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
assert(!/\b(DROP\s+(TABLE|TYPE|COLUMN|INDEX|CONSTRAINT)|TRUNCATE|INSERT\s+INTO|DELETE\s+FROM|RENAME)\b/i.test(topLevel.replace(/ON DELETE (CASCADE|SET NULL|RESTRICT)/g, '')), 'no DROP/TRUNCATE/INSERT/DELETE/RENAME (no backfill, no destructive change)');
assert(!/\bUPDATE\s+"/.test(topLevel), 'no UPDATE statements over data');
assert(!/ALTER TYPE/i.test(sql), 'no ALTER TYPE');
const alters = [...topLevel.matchAll(/ALTER TABLE "(\w+)"/g)].map((m) => m[1]);
assert(alters.every((t) => ['ConsentTextVersion', 'CommercialConsentEvent'].includes(t)), 'ALTER TABLE only on the two new tables');
assert(
  [...topLevel.matchAll(/CREATE (UNIQUE )?INDEX "(\w+)" ON "(\w+)"/g)].every(
    ([, , , table]) => ['ConsentTextVersion', 'CommercialConsentEvent', 'ContactIdentity'].includes(table),
  ),
  'indexes only on the new tables (plus the FK-target unique index of ContactIdentity)',
);
assert(/CREATE UNIQUE INDEX "ContactIdentity_id_contactId_tenantId_type_key" ON "ContactIdentity"\("id", "contactId", "tenantId", "type"\)/.test(sql), 'the only change to an M2 table is an additive unique index');
assert(!/ALTER TABLE "(User|Tenant|Contact|ContactIdentity|ContactInteraction|UserMarketingPreference)"/.test(sql), 'no existing table is altered');
assert((sql.match(/CREATE TYPE/g) ?? []).length === 3, 'exactly 3 new enums');

// --- Approved enums ---
assert(/EMAIL\s+WHATSAPP/.test(enumBlock('ConsentChannel')), 'ConsentChannel: EMAIL, WHATSAPP');
for (const a of ['REQUESTED', 'GRANTED', 'REVOKED', 'SUPPRESSED', 'SUPPRESSION_LIFTED', 'REQUEST_INVALIDATED']) {
  assert(new RegExp(`\\n\\s+${a}\\n`).test(enumBlock('ConsentAction')), `ConsentAction has ${a}`);
}
assert(/SUBJECT\s+ADMIN\s+SYSTEM/.test(enumBlock('ConsentActorType')), 'ConsentActorType: SUBJECT, ADMIN, SYSTEM (no MARKETING actor)');

// --- Minimization: no IP / UA / tokens / free payloads / credentials ---
for (const forbidden of ['ip', 'ipAddress', 'ipHash', 'userAgent', 'ua', 'token', 'tokenHash', 'payload', 'message', 'body', 'notes', 'secret', 'password', 'email', 'phone', 'metadata']) {
  assert(!new RegExp(`\\n\\s+${forbidden}\\s`, 'i').test(event), `CommercialConsentEvent has no "${forbidden}" column`);
}
assert(!/\bJson\b/.test(event + text), 'no Json columns in the consent models');
assert(!/updatedAt/.test(event + text), 'append-only models carry no updatedAt');
assert(/\n\s+text\s+String\n/.test(text) && /\n\s+contentHash\s+String\n/.test(text), 'ConsentTextVersion keeps the exact text and its hash');

// --- Tenant isolation and referential integrity ---
assert(/\n\s+tenantId\s+String\n/.test(event) && /\n\s+tenantId\s+String\n/.test(text), 'both models have a required tenantId');
assert(/fields: \[contactId, tenantId\], references: \[id, tenantId\], onDelete: Restrict/.test(event), 'event -> contact: composite tenant FK (Restrict)');
assert(/fields: \[identityId, contactId, tenantId, identityType\], references: \[id, contactId, tenantId, type\], onDelete: Restrict/.test(event), 'event -> identity: same contact, same tenant, same type (composite FK, Restrict)');
assert(/@@unique\(\[id, contactId, tenantId, type\]\)/.test(identity), 'ContactIdentity exposes (id, contactId, tenantId, type) as the FK target');
assert(/fields: \[textVersionId, tenantId, channel, purpose\], references: \[id, tenantId, channel, purpose\], onDelete: Restrict/.test(event), 'event -> text version: same tenant, channel and purpose (composite FK, Restrict)');
assert(/@@unique\(\[id, tenantId, channel, purpose\]\)/.test(text), 'ConsentTextVersion exposes the composite FK target');
assert(/"CommercialConsentEvent_userId_fkey".* ON DELETE SET NULL/.test(sql), 'SQL: deleting a user only nulls userId');
assert(/"CommercialConsentEvent_actorUserId_fkey".* ON DELETE SET NULL/.test(sql), 'SQL: deleting a user only nulls actorUserId');
assert(/FOREIGN KEY \("contactId", "tenantId"\) REFERENCES "Contact"\("id", "tenantId"\) ON DELETE RESTRICT/.test(sql), 'SQL: contact FK is composite and RESTRICT');
assert(/FOREIGN KEY \("identityId", "contactId", "tenantId", "identityType"\) REFERENCES "ContactIdentity"\("id", "contactId", "tenantId", "type"\) ON DELETE RESTRICT/.test(sql), 'SQL: identity FK is composite and RESTRICT');
assert(/"ConsentTextVersion_tenantId_fkey" FOREIGN KEY \("tenantId"\) REFERENCES "Tenant"\("id"\) ON DELETE RESTRICT/.test(sql), 'SQL: text version -> Tenant is RESTRICT');
assert(/u\."tenantId" = NEW\."tenantId"/.test(sql) && /NEW\."userId" IS NOT NULL AND NOT EXISTS/.test(sql) && /NEW\."actorUserId" IS NOT NULL AND NOT EXISTS/.test(sql), 'SQL: trigger validates the tenant of userId and actorUserId');

// --- Idempotency and deterministic order ---
assert(/@@unique\(\[tenantId, sourceChannel, requestKey\]\)/.test(event), 'idempotency key unique per tenant and source channel');
assert(/@@unique\(\[tenantId, contactId, channel, streamSeq\]\)/.test(event), 'one streamSeq per (tenant, contact, channel)');
assert(/streamSeq" <= last_seq/.test(sql), 'SQL: streamSeq only grows');

// --- Integrity rules in SQL ---
assert(/"CommercialConsentEvent_channel_identity_check"/.test(sql) && /"channel" = 'EMAIL' AND "identityType" = 'EMAIL'/.test(sql) && /"channel" = 'WHATSAPP' AND "identityType" = 'PHONE'/.test(sql), 'SQL: channel <-> identity type coherence');
assert(/"action" NOT IN \('REQUESTED', 'GRANTED'\) OR "actorType" = 'SUBJECT'/.test(sql), 'SQL: only the subject requests or grants consent (ADMIN/SYSTEM cannot)');
assert(/\("action" = 'GRANTED'\) = \("subjectProof" IS NOT NULL\)/.test(sql), 'SQL: GRANTED requires proof of the subject, and only GRANTED carries it');
assert(/"action" <> 'SUPPRESSION_LIFTED' OR "actorType" = 'ADMIN'/.test(sql), 'SQL: only ADMIN lifts a suppression');
assert(/u\."role" = 'ADMIN'/.test(sql), 'SQL: an ADMIN actor must be an ADMIN user of the tenant');
assert(/'MARKETING', 'SCANNER'/.test(sql), 'SQL: ACCOUNT_SESSION proof excludes MARKETING and SCANNER accounts');
assert(/GRANTED cannot be recorded while a suppression is in force/.test(sql), 'SQL: GRANTED is rejected under a suppression in force');
assert(!/"actorType" IN \([^)]*MARKETING/.test(sql), 'SQL: MARKETING is not an actor type');
assert(/\("action" IN \('REQUESTED', 'GRANTED'\)\) = \("textVersionId" IS NOT NULL\)/.test(sql), 'SQL: request and grant reference the accepted text version');
assert(/"payloadHash" ~ '\^\[0-9a-f\]\{64\}\$'/.test(sql), 'SQL: payloadHash is a sha-256 digest');

// --- Text immutability ---
assert(/"contentHash" = encode\(sha256\(convert_to\("text", 'UTF8'\)\), 'hex'\)/.test(sql), 'SQL: the hash of the text is verified by the database');
assert(/BEFORE UPDATE OR DELETE ON "ConsentTextVersion"/.test(sql) && /ConsentTextVersion is immutable/.test(sql), 'SQL: ConsentTextVersion cannot be updated or deleted');

// --- Append-only, but anonymization-ready ---
assert(/BEFORE UPDATE OR DELETE ON "CommercialConsentEvent"/.test(sql), 'SQL: ledger guard trigger on UPDATE and DELETE');
assert(/TG_OP = 'DELETE' THEN\s+RAISE EXCEPTION 'CommercialConsentEvent is append-only/.test(sql), 'SQL: DELETE is rejected');
assert(/to_jsonb\(NEW\) - 'anonymizedAt' - 'userId' - 'actorUserId'/.test(sql), 'SQL: UPDATE may only touch anonymizedAt, userId and actorUserId (authorized anonymization)');
assert(/NEW\."userId" IS NOT NULL AND NEW\."userId" IS DISTINCT FROM OLD\."userId"/.test(sql), 'SQL: references to people can only be removed, never re-pointed');
assert(/"anonymizedAt" IS NULL OR \("userId" IS NULL AND "actorUserId" IS NULL\)/.test(sql), 'SQL: an anonymized event holds no person reference');
assert(/"subjectProof" IS DISTINCT FROM 'ACCOUNT_SESSION' OR "userId" IS NOT DISTINCT FROM "actorUserId"/.test(sql), 'SQL: CHECKs tolerate ON DELETE SET NULL and anonymization');

// --- Existing consent and campaign models are untouched ---
const pref = modelBlock('UserMarketingPreference');
assert(!/Consent/i.test(pref), 'UserMarketingPreference does not reference the ledger');
assert(!/Consent/.test(modelBlock('AdminCampaignDelivery')), 'campaign deliveries do not reference the ledger');

console.log('\nALL CONSENT SCHEMA CHECKS PASSED (static only; PostgreSQL behaviour NOT executed)');
