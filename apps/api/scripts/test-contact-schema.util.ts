/**
 * M2-S2 — Static checks of the contacts schema and its migration (no DB, nothing is executed against PostgreSQL).
 * Run: pnpm --filter api run test:contact-schema
 *
 * The real SQL behaviour (CHECK, unique indexes, FKs) is NOT verified here: it is an item of
 * docs/audits/M2_QA_STAGING_CHECKLIST.md.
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
const migDir = '20261202140000_contact_base';
const sql = readFileSync(join(root, 'migrations', migDir, 'migration.sql'), 'utf8');

function modelBlock(name: string): string {
  const m = schema.match(new RegExp(`^model ${name} \\{[\\s\\S]*?^\\}`, 'm'));
  if (!m) throw new Error(`model ${name} not found`);
  return m[0];
}
const contact = modelBlock('Contact');
const identity = modelBlock('ContactIdentity');
const interaction = modelBlock('ContactInteraction');
const sqlStatements = sql
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

// --- Migration is additive and ordered after the Marketing migrations ---
const names = readdirSync(join(root, 'migrations')).filter((n) => /^\d{14}_/.test(n)).sort();
assert(
  names.includes(migDir) && names.indexOf(migDir) === names.indexOf('20261202130000_marketing_staff_account') + 1,
  'the contacts migration directly follows the Marketing migrations (later migrations may exist)',
);
assert(names.includes('20261202130000_marketing_staff_account'), 'historical Marketing migrations are present');
assert(
  sqlStatements.every((s) =>
    /^(CREATE TYPE|CREATE TABLE|CREATE UNIQUE INDEX|CREATE INDEX|ALTER TABLE "Contact(Identity|Interaction)?" ADD (CONSTRAINT|CONSTRAINT))/.test(s),
  ),
  'only CREATE TYPE/TABLE/INDEX and ADD CONSTRAINT on the new tables (additive)',
);
const sqlNoFkActions = sqlStatements.join(';\n').replace(/ON (DELETE|UPDATE) (CASCADE|SET NULL|RESTRICT)/g, '');
assert(
  !/\b(DROP|DELETE|UPDATE|INSERT|TRUNCATE|RENAME)\b/i.test(sqlNoFkActions) && !/ALTER TYPE/i.test(sql),
  'no DROP/DELETE/UPDATE/INSERT/TRUNCATE/ALTER TYPE in the migration (no backfill)',
);
assert(!/ALTER TABLE "(User|Tenant)"/.test(sql), 'User and Tenant tables are not altered');

// --- Tenant isolation ---
for (const [n, b] of [
  ['Contact', contact],
  ['ContactIdentity', identity],
  ['ContactInteraction', interaction],
] as const) {
  assert(/\n\s+tenantId\s+String\n/.test(b), `${n} has a required tenantId`);
}
const compositeFk = /fields: \[contactId, tenantId\], references: \[id, tenantId\], onDelete: Restrict/;
assert(compositeFk.test(identity), 'identity -> contact uses a composite tenant FK (Restrict)');
assert(compositeFk.test(interaction), 'interaction -> contact uses a composite tenant FK (Restrict)');
assert(/@@unique\(\[id, tenantId\]\)/.test(contact), 'Contact exposes (id, tenantId) as the FK target');
assert(
  /FOREIGN KEY \("contactId", "tenantId"\) REFERENCES "Contact"\("id", "tenantId"\) ON DELETE RESTRICT/.test(sql),
  'SQL: composite FKs are RESTRICT',
);
assert(
  /"Contact_tenantId_fkey" FOREIGN KEY \("tenantId"\) REFERENCES "Tenant"\("id"\) ON DELETE RESTRICT/.test(sql),
  'SQL: Contact -> Tenant is RESTRICT',
);
assert(/"Contact_linkedUserId_fkey".* ON DELETE SET NULL/.test(sql), 'SQL: deleting a user only nulls linkedUserId');
assert(/"ContactInteraction_actorUserId_fkey".* ON DELETE SET NULL/.test(sql), 'SQL: deleting a user only nulls actorUserId');

// --- Identity: phone is NOT unique per tenant; email is, through the helper key ---
assert(/@@unique\(\[tenantId, emailUniqueKey\]\)/.test(identity), 'email uniqueness per tenant through emailUniqueKey');
assert(/@@unique\(\[contactId, primaryKey\]\)/.test(identity), 'one active primary per type and contact (primaryKey)');
assert(!/@@unique\(\[tenantId, type, valueNormalized\]\)/.test(identity), 'value is NOT unique per tenant (shared phones allowed)');
assert(!/CREATE UNIQUE INDEX "ContactIdentity_tenantId_type_valueNormalized/.test(sql), 'SQL: no unique index over (tenantId, type, valueNormalized)');
assert(/CREATE INDEX "ContactIdentity_tenantId_type_valueNormalized_idx"/.test(sql), 'SQL: lookup index (tenantId, type, valueNormalized) is non-unique');
for (const c of ['email_key_check', 'primary_key_check', 'verification_check', 'value_format_check', 'anonymized_check']) {
  assert(sql.includes(`"ContactIdentity_${c}"`), `SQL: ContactIdentity_${c} present`);
}
assert(
  /\("type" = 'EMAIL' AND "retiredAt" IS NULL\) = \("emailUniqueKey" IS NOT NULL\)/.test(sql),
  'SQL: emailUniqueKey is set exactly for active emails',
);
assert(/"emailUniqueKey" = "valueNormalized"/.test(sql), 'SQL: emailUniqueKey must equal the normalized value');
assert(/\("isPrimary" AND "retiredAt" IS NULL\) = \("primaryKey" IS NOT NULL\)/.test(sql), 'SQL: primaryKey is set exactly for active primaries');
assert(/NOT \("isPrimary" AND "retiredAt" IS NOT NULL\)/.test(sql), 'SQL: a retired identity is never primary');
assert(/\("verifiedAt" IS NULL\) = \("verifiedVia" IS NULL\)/.test(sql), 'SQL: verified identities carry their evidence');
assert(sql.includes('^\\+[1-9][0-9]{6,14}$'), 'SQL: phones must be E.164');

// --- Contact: no email/phone/consent/age columns ---
for (const forbidden of ['email', 'phone', 'age', 'optIn', 'consent', 'unsubscribe', 'token', 'password']) {
  assert(!new RegExp(`\\n\\s+${forbidden}\\w*\\s`, 'i').test(contact), `Contact has no "${forbidden}" column`);
}
assert(/birthDate\s+DateTime\?\s+@db\.Date/.test(contact), 'birthDate is a nullable calendar date');
assert(/"Contact_anonymized_check"/.test(sql) && /"Contact_link_evidence_check"/.test(sql), 'SQL: anonymization and link evidence checks');
assert(
  /"Contact_link_evidence_check"\s+CHECK \("linkedUserId" IS NULL OR /.test(sql),
  'SQL: link check tolerates ON DELETE SET NULL of the user',
);
assert(/linkedUserId\s+String\?\s+@unique/.test(contact), 'one contact per user (linkedUserId unique)');

// --- Interaction: structured, append-only, idempotent, no free payload ---
assert(/@@unique\(\[tenantId, sourceChannel, requestKey\]\)/.test(interaction), 'idempotency key unique per tenant and channel');
for (const forbidden of ['payload', 'message', 'body', 'text', 'ip', 'userAgent', 'token', 'secret', 'password', 'notes']) {
  assert(!new RegExp(`\\n\\s+${forbidden}\\s`, 'i').test(interaction), `ContactInteraction has no "${forbidden}" column`);
}
assert(!/\bJson\b/.test(contact + identity + interaction), 'no Json columns in the contact models');
assert(/"ContactInteraction_structured_check"/.test(sql), 'SQL: structured interaction check');
assert(!/updatedAt/.test(interaction), 'interaction rows have no updatedAt (append-only)');

// --- Existing consent model is untouched ---
assert(!/contact/i.test(modelBlock('UserMarketingPreference')), 'UserMarketingPreference does not reference contacts');
assert(!/Contact/.test(modelBlock('AdminCampaignDelivery')), 'campaign deliveries do not reference contacts');

console.log('\nALL CONTACT SCHEMA CHECKS PASSED (static only; PostgreSQL behaviour NOT executed)');
