/**
 * M4 — Static guarantees of the Marketing contacts module: guard stack, read-only controllers, no writes to personal data,
 * no download/export, tenant never from the client, migration shape. Reads source files only (no database, no HTTP).
 * Run: pnpm --filter api run test:marketing-contacts-static
 */
import 'reflect-metadata';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { JwtOrDevAuthGuard } from '../src/auth/jwt-or-dev-auth.guard';
import { MarketingGuard } from '../src/modules/marketing/marketing.guard';
import { MarketingContactsController } from '../src/modules/marketing-contacts/marketing-contacts.controller';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const root = join(__dirname, '..');
const moduleDir = join(root, 'src/modules/marketing-contacts');
const files = readdirSync(moduleDir).filter((f) => f.endsWith('.ts'));
const read = (f: string) => readFileSync(join(moduleDir, f), 'utf8');
const all = files.map((f) => ({ f, src: read(f) }));

// ---- guard stack of every controller of the module
const controllerFiles = all.filter((x) => /\.controller\.ts$/.test(x.f));
assert(controllerFiles.length >= 1, `the module has ${controllerFiles.length} controller file(s)`);
for (const { f, src } of controllerFiles) {
  assert(/@UseGuards\(JwtOrDevAuthGuard, MarketingGuard\)/.test(src), `${f}: class-level JwtOrDevAuthGuard + MarketingGuard (deny by default; no RolesGuard bypass)`);
  assert(!/@Public\(|@SkipAuth|OptionalJwt/.test(src), `${f}: no public or optional-auth endpoint`);
  assert(/@Controller\('marketing\//.test(src), `${f}: routes live under /marketing`);
  const routes = (src.match(/^  @(Get|Post|Patch|Delete)\(/gm) ?? []).length;
  const noStore = (src.match(/@Header\('Cache-Control', NO_STORE\)/g) ?? []).length;
  assert(routes > 0 && routes === noStore && /const NO_STORE = 'private, no-store'/.test(src), `${f}: every route (${routes}) answers with Cache-Control: private, no-store (personal data is never cached)`);
}
const guards: unknown[] = Reflect.getMetadata('__guards__', MarketingContactsController) ?? [];
assert(guards[0] === JwtOrDevAuthGuard && guards[1] === MarketingGuard, 'runtime metadata: identity guard runs BEFORE the Marketing guard');

// ---- the contacts controller is read-only
{
  const src = read('marketing-contacts.controller.ts');
  assert(!/@(Post|Put|Patch|Delete)\(/.test(src), 'the contacts controller exposes only GET (no write verb)');
  assert(!/@Req\(|@Body\(/.test(src), 'it does not read the raw request or a body');
  const seg = read('marketing-segments.controller.ts');
  assert(/@Post\(\)/.test(seg) && /@Patch\(/.test(seg) && /@Delete\(/.test(seg) && !/@Put\(/.test(seg), 'only the segments controller writes (create, patch, logical delete)');
  assert(/ZodValidationPipe\(createSegmentBodySchema\)/.test(seg) && /ZodValidationPipe\(updateSegmentBodySchema\)/.test(seg), 'segment bodies are validated with the strict shared schemas');
  assert(!/tenantId\s*[:=]\s*(query|body|params)/i.test(src) && /ctx\.tenantId|CurrentMarketingContext/.test(src), 'the tenant only comes from the guard context');
}

// ---- no write to personal data / consent / interactions anywhere in the module
{
  const forbidden = /\.(contact|contactIdentity|contactInteraction|commercialConsentEvent|consentTextVersion|userMarketingPreference|pendingConsentIntent|user)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/;
  for (const { f, src } of all) assert(!forbidden.test(src), `${f}: no write to contacts, identities, interactions, consents, preferences or users`);
  const raw = /\$executeRaw|\$queryRaw|\$queryRawUnsafe|\$executeRawUnsafe/;
  for (const { f, src } of all) assert(!raw.test(src), `${f}: no raw SQL (all queries are parameterized Prisma calls)`);
  for (const { f, src } of all) assert(!/ContactsCaptureService|ContactsLinkService|ConsentService\b|ConsentOptOutService/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), `${f}: does not call the writers of contacts or of the ledger`);
}

// ---- no export / download mechanism
{
  const bad = /text\/csv|Content-Disposition|\.xlsx|createReadStream|StreamableFile|@Res\(|res\.(send|attachment|download)/i;
  for (const { f, src } of all) assert(!bad.test(src), `${f}: no CSV/Excel/download or streaming mechanism (exports need a specific approval)`);
}

// ---- audit payloads never carry personal data
{
  const src = ['marketing-contacts.service.ts', 'marketing-segments.service.ts', 'marketing-recipients.service.ts'].map(read).join(' ');
  const metadataCalls = [...src.matchAll(/metadata:\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert(metadataCalls.length >= 6, `found ${metadataCalls.length} audit metadata literals`);
  for (const m of metadataCalls) assert(!/email|phone|birth|fullName|name\b|search|query|filters:|description/i.test(m.replace(/'[A-Z_]+'/g, '')), `audit metadata «${m.trim()}» holds references only`);
}

// ---- migration shape
{
  const sql = readFileSync(join(root, 'prisma/migrations/20261202170000_marketing_segments/migration.sql'), 'utf8');
  const code = sql.replace(/--.*$/gm, '');
  assert(/CREATE TABLE "MarketingSegment"/.test(code) && /CREATE TYPE "MarketingSegmentVisibility"/.test(code), 'creates the segment table and its enum');
  assert(!/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+"/i.test(code.replace(/DROP TRIGGER/g, '')), 'additive: no DROP, TRUNCATE, DELETE or UPDATE of existing data');
  const alters = [...code.matchAll(/ALTER TABLE "([A-Za-z]+)"/g)].map((m) => m[1]);
  assert(alters.every((t) => t === 'MarketingSegment'), 'only the new table is altered');
  const enumValues = [...code.matchAll(/ALTER TYPE "AuditAction" ADD VALUE '([A-Z_]+)'/g)].map((m) => m[1]);
  assert(enumValues.length === 6 && enumValues.every((v) => v.startsWith('MARKETING_')), 'adds exactly the 6 MARKETING_* audit actions');
  const schema = readFileSync(join(root, 'prisma/schema.prisma'), 'utf8');
  for (const v of enumValues) assert(new RegExp(`\\n  ${v}\\n`).test(schema), `schema.prisma declares ${v}`);
  assert(/"MarketingSegment_tenantId_activeNameKey_key" ON "MarketingSegment"\("tenantId", "activeNameKey"\)/.test(code), 'unique name among ACTIVE segments of a tenant (NULL once deleted)');
  assert(/"createdByUserId_fkey|MarketingSegment_createdByUserId_fkey/.test(code) && (code.match(/ON DELETE SET NULL/g) ?? []).length === 3, 'user references are SET NULL: deleting an owner never deletes a shared segment');
  assert(!/ON DELETE CASCADE/.test(code), 'no cascade deletion');
  assert(/MarketingSegment_tenantId_fkey[^;]*ON DELETE RESTRICT/.test(code), 'tenant reference is RESTRICT');
  assert(/CREATE TRIGGER "MarketingSegment_guard_trg"/.test(code) && /u\."tenantId" = NEW\."tenantId"/.test(code), 'a trigger keeps owner/updater/deleter inside the segment tenant');
  assert(!/count|matching|eligible/i.test(code.replace(/-- .*/g, '').replace(/char_length/g, '')), 'no persisted contact counts or eligibility in the segment table');
  assert(/jsonb_typeof\("filters"\) = 'object'/.test(code) && /"deletedAt" IS NULL AND "activeNameKey" IS NOT NULL/.test(code), 'CHECKs: filters object, name key coherent with the soft delete');
}

console.log('\nALL MARKETING CONTACTS STATIC TESTS PASSED (source scan; no database, no HTTP)');
