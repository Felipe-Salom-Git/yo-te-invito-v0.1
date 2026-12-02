/**
 * M5.2-S2 — Static guards (read the sources; no database, network or browser): the captation module never writes the consent ledger,
 * never stores files nor calls the network, has guarded and no-store controllers, no export of contacts, pinned dependencies and an
 * additive migration consistent with the schema. Run: pnpm --filter api run test:external-contacts-static
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const moduleDir = join(root, 'src', 'modules', 'marketing-external-contacts');
const files = walk(moduleDir);
const src = files.map((f) => strip(readFileSync(f, 'utf8'))).join('\n');

// --- the module never writes the consent ledger nor asks for consent
assert(!/ConsentService|grantConsent|requestConsent|confirmDoubleOptIn|modules\/consent/.test(src), 'the captation module never uses the consent service (nothing here can grant or request consent)');
assert(!/commercialConsentEvent\.(create|createMany|update|updateMany|upsert|delete|deleteMany)/.test(src), 'the module never writes the consent ledger (it only reads it)');
assert(!/userMarketingPreference|emailOptIn/.test(src), 'the module never touches the legacy preferences');
assert(!/contactConfirmationRequest\.create/.test(src), 'S2 never creates confirmation requests (the double opt-in is S3)');

// --- files are never stored; nothing leaves the process
assert(!/diskStorage|dest\s*:|writeFile|createWriteStream|appendFile|mkdir|tmpdir|unlink/.test(src), 'import files are never written to disk');
assert(!/\bfetch\(|axios|https?\.request|node:http|node:https|nodemailer|EmailService|EmailQueue/.test(src), 'the module has no network or mail access');
assert(!/console\.(log|info|debug)/.test(src), 'no console logging of file content');
assert(!/process\.env/.test(src.replace(/readImportLimits\(process\.env\)/g, '')), 'limits come only from the operator\'s environment through the config service');

// --- controllers
const controller = strip(read('src/modules/marketing-external-contacts/external-contacts.controller.ts'));
assert((controller.match(/@UseGuards\(JwtOrDevAuthGuard, MarketingGuard\)/g) ?? []).length === 2, 'both controllers use JwtOrDevAuthGuard + MarketingGuard');
const routes = (controller.match(/@(Get|Post|Patch|Put|Delete)\(/g) ?? []).length;
const noStore = (controller.match(/@Header\('Cache-Control', NO_STORE\)/g) ?? []).length;
assert(routes === noStore && routes >= 9, `every route (${routes}) is private, no-store`);
assert(!/tenantId|@Req\(|request\.(body|query)\.tenant/.test(controller), 'the tenant never comes from the request');
assert(!/@Delete\(|@Put\(/.test(controller), 'no delete or replace routes (no physical deletion by Marketing)');
assert(!/@(Get|Post|Patch)\(['"][^'"]*(export|download|dump)/i.test(controller) && (controller.match(/Content-Disposition/g) ?? []).length === 1, 'there is no export of contacts: the only attachment is the template');
assert(/IMPORT_TEMPLATE_HEADERS\.join/.test(controller) && !/prisma|contact\.find/.test(controller), 'the only downloadable file is the static empty template');
assert(/fileSize: IMPORT_HARD_MAX_BYTES \+ 1, files: 1/.test(controller), 'the upload is capped by the transport (memory storage, one file)');
const importService = strip(read('src/modules/marketing-external-contacts/contact-import.service.ts'));
assert(/assertImportWriter\(ctx\);/.test(importService) && /role !== 'MARKETING'/.test(importService), 'importing is MARKETING-only in the service (not only in the controller)');
const history = strip(read('src/modules/marketing-external-contacts/contact-import-history.service.ts'));
assert(/ctx\.role !== 'ADMIN'\) throw new ExternalContactError\('FORBIDDEN_ROLE'\)/.test(history), 'the evidence review is ADMIN-only in the service');
assert((history.match(/tenantId: ctx\.tenantId/g) ?? []).length >= 6, 'every history query is tenant-scoped');
assert(!/issues:\s*row\.issues/.test(read('src/modules/marketing-external-contacts/import-views.ts').replace(/toImportDetail[\s\S]*/, '')), 'summaries never include row-level issues');

// --- dependencies: exactly the two approved, pinned
const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
assert(pkg.dependencies['csv-parse'] === '7.0.3' && pkg.dependencies['read-excel-file'] === '9.3.17', 'csv-parse and read-excel-file are pinned to exact versions (no ^ or ~)');
assert(!Object.keys(pkg.dependencies).some((d) => ['xlsx', 'exceljs', 'papaparse', 'sheetjs', 'jszip', 'adm-zip', 'unzipper'].includes(d)), 'no other spreadsheet or zip dependency');

// --- schema and migration
const schema = read('prisma/schema.prisma');
const mig = read('prisma/migrations/20261203100000_marketing_external_contacts/migration.sql');
const model = (name: string) => (schema.match(new RegExp(`model ${name} \\{[\\s\\S]*?\\n\\}`)) ?? [''])[0];
const importModel = model('ContactImport');
const requestModel = model('ContactConfirmationRequest');
assert(importModel.length > 0 && !/\b(email|phone|fullName|firstName|lastName|birthDate|city)\b\s+String/.test(importModel), 'ContactImport has no personal-data columns');
assert(!/\bfile\b|\bcontent\b|\bbuffer\b|\bbody\b/i.test(importModel.replace(/\/\/\/.*$/gm, '')), 'ContactImport has no column for the file');
assert(/tokenHash/.test(requestModel) && !/\btoken\s+String/.test(requestModel), 'a confirmation request stores only the token hash');
assert(!/\b(DROP|DELETE FROM|TRUNCATE|RENAME)\b/i.test(mig.replace(/--.*$/gm, '')), 'the migration is additive (no DROP, DELETE, TRUNCATE or RENAME)');
assert(!/\bUPDATE\s+"/.test(mig.replace(/--.*$/gm, '').replace(/TG_OP = 'UPDATE'|BEFORE INSERT OR UPDATE OR DELETE|OLD\./g, '')), 'the migration modifies no existing row');
const alters = (mig.match(/ALTER TABLE "(\w+)"/g) ?? []).map((s) => s.replace(/ALTER TABLE |"/g, ''));
assert(alters.every((t) => ['ContactInteraction', 'MarketingCampaign', 'ContactImport', 'ContactConfirmationRequest'].includes(t)), 'only the expected tables are altered');
assert(/ALTER TABLE "ContactInteraction" ADD COLUMN/.test(mig) && /ALTER TABLE "MarketingCampaign" ADD COLUMN/.test(mig), 'existing tables only gain nullable columns');
const newColumns = mig.match(/ALTER TABLE "(ContactInteraction|MarketingCampaign)" ADD COLUMN[^;]*;/g)?.join('') ?? '';
assert(!/NOT NULL/.test(newColumns), 'the new columns on existing tables are nullable (no backfill)');
const enumsIn = (text: string, kind: 'schema' | 'sql') => {
  const out = new Map<string, string[]>();
  if (kind === 'schema') for (const m of text.matchAll(/enum (\w+) \{([^}]*)\}/g)) out.set(m[1], m[2].split('\n').map((l) => l.replace(/\/\/\/.*$/, '').trim()).filter(Boolean));
  else for (const m of text.matchAll(/CREATE TYPE "(\w+)" AS ENUM \(([^)]*)\)/g)) out.set(m[1], [...m[2].matchAll(/'(\w+)'/g)].map((x) => x[1]));
  return out;
};
const sqlEnums = enumsIn(mig, 'sql');
const schemaEnums = enumsIn(schema, 'schema');
assert(sqlEnums.size === 9, 'the migration creates the 9 new enums');
for (const [name, values] of sqlEnums) assert(JSON.stringify(schemaEnums.get(name)) === JSON.stringify(values), `enum ${name}: schema and migration agree`);
const checkSection = mig.split('-- CHECK (escritos a mano)')[1] ?? '';
assert(!/SUBJECT_DECLARED|MARKETING_CONTACT_|MARKETING_IMPORT_|MARKETING_CONFIRMATION_|CONSENT_DOUBLE_OPT_IN/.test(checkSection), 'no CHECK or trigger uses a value added to an EXISTING enum (PostgreSQL forbids it in the same transaction)');
assert((mig.match(/CREATE TRIGGER/g) ?? []).length === 2 && /ContactImport_guard/.test(mig) && /ContactConfirmationRequest_guard/.test(mig), 'the two integrity triggers are present');
assert(/"expiresAt" <= "createdAt" \+ interval '48 hours'/.test(mig), 'the confirmation link lifetime is capped at 48 hours in the database');
assert(/"captureBasis" <> 'SUBJECT_REQUEST'/.test(mig), 'the database refuses an import that claims «the holder asked»');
assert(/ContactImport_tenantId_confirmKey_key/.test(mig) && !/UNIQUE INDEX "ContactImport_fileSha256/.test(mig), 'the import idempotency key is per tenant and is not the file hash alone');

// --- other guards
const rules = strip(read('src/modules/marketing-campaigns/marketing-campaigns.service.ts'));
assert(!/INVALIDATING_KEYS = \[[^\]]*objective/.test(rules), 'the commercial objective does not invalidate a confirmation (metadata, like the name)');
const capture = strip(read('src/modules/contacts/contacts-capture.service.ts'));
assert(!/consent|Consent/.test(capture), 'the capture service still knows nothing about consent');
assert(/MarketingExternalContactsModule/.test(read('src/app.module.ts')), 'the module is registered in the application');
assert(!/xlsx|csv/i.test(strip(read('src/modules/marketing-contacts/marketing-recipients.service.ts'))), 'the recipients view still has no export');

console.log('\nALL EXTERNAL CONTACTS STATIC TESTS PASSED (source scan; nothing executed against a database)');
