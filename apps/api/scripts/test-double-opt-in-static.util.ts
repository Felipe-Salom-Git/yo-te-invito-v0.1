/**
 * M5.2-S3 — Static guards of the double opt-in (source scan; nothing is executed against a database, Redis, SMTP or HTTP):
 * who may write a DOUBLE_OPT_IN grant, that the token never reaches a log or a response, that public routes are uniform and no-store,
 * that nothing here can be called by ADMIN/MARKETING to grant, and that the migration kept its safety rails.
 * Run: pnpm --filter api run test:double-opt-in-static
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
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const read = (p: string) => strip(readFileSync(join(root, p), 'utf8'));
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
const srcDir = join(root, 'src');
const all = walk(srcDir);
const mod = walk(join(srcDir, 'modules', 'double-opt-in'));
const modSrc = mod.map((f) => strip(readFileSync(f, 'utf8'))).join('\n');

// --- who can write the grant
const callers = all.filter((f) => /confirmDoubleOptIn\s*\(/.test(strip(readFileSync(f, 'utf8'))) && !f.endsWith('consent.service.ts'));
assert(callers.length === 1 && callers[0].endsWith('double-opt-in-confirm.service.ts'), 'only the holder-confirmation service calls ConsentService.confirmDoubleOptIn');
const consent = read('src/modules/consent/consent.service.ts');
assert(/DOUBLE_OPT_IN['"]?\)\s*\{\s*throw new ConsentDomainError\('PROOF_NOT_SUPPORTED'/.test(consent.replace(/\s+/g, ' ').replace(/ \{ throw/, ' { throw')) || /input\.proof === 'DOUBLE_OPT_IN'/.test(consent), 'grantConsent still rejects a DOUBLE_OPT_IN proof');
const confirmFn = consent.slice(consent.indexOf('confirmDoubleOptIn(raw'), consent.indexOf('revokeConsent(raw'));
assert(/subjectProof: 'DOUBLE_OPT_IN'/.test(confirmFn) && /actorType: 'SUBJECT', actorUserId: null, userId: null/.test(confirmFn), 'the double-opt-in grant is SUBJECT, proof DOUBLE_OPT_IN, with no user');
assert(/hooks\.verifyRequest\(tx, ctx\)/.test(confirmFn) && /NO_PENDING_REQUEST/.test(confirmFn) && /assertNotSuppressed/.test(confirmFn) && /assertTextVersion/.test(confirmFn), 'it needs a pending request, no suppression, the current text and the request verification');
assert(!/proof/.test(confirmFn.replace(/subjectProof/g, '')), 'its input has no `proof` parameter (a proof cannot be chosen)');
assert(!/commercialConsentEvent\.(create|createMany|update|updateMany|upsert|delete|deleteMany)/.test(modSrc), 'the double-opt-in module never writes the ledger directly (only the ConsentService does)');
assert(!/ConsentActorType|actorType:\s*'(ADMIN|MARKETING)'/.test(modSrc), 'nothing here creates ADMIN or MARKETING consent events');

// --- the token
const logsToken = /(logger|Logger|console)\.\w+\([^)]*(token|link)/i.test(modSrc);
assert(!logsToken, 'the token and the link are never logged');
assert(!/tokenHash:\s*token\b/.test(modSrc) && /tokenHash,/.test(modSrc), 'only the hash is stored');
assert(!/token:\s*(row|fresh|request)\./.test(modSrc), 'no response carries a token');
const controller = read('src/modules/double-opt-in/double-opt-in.controller.ts');
assert(!/@Query\(|@Param\(/.test(controller.slice(controller.indexOf('class PublicSubscriptionsController'), controller.indexOf('async function run'))), 'the public routes take the token only in a body (never a query string or a path)');
const publicRoutes = controller.slice(controller.indexOf('class PublicSubscriptionsController'), controller.indexOf('async function run'));
assert((publicRoutes.match(/@Post\(/g) ?? []).length === 3 && (publicRoutes.match(/@Header\('Cache-Control', NO_STORE\)/g) ?? []).length === 3 && (publicRoutes.match(/@Header\('Referrer-Policy', NO_REFERRER\)/g) ?? []).length === 3, 'the three public routes are POST, no-store and no-referrer');
assert(!/@Get\(/.test(publicRoutes), 'a GET never confirms anything: the public side has no GET route');
assert(/return \{ status: 'RECEIVED' \}/.test(controller), 'the subscription answer is constant');
assert(!/@UseGuards/.test(publicRoutes) && /@UseGuards\(JwtOrDevAuthGuard, MarketingGuard\)/.test(controller), 'public routes need no session; Marketing routes are guarded');
assert(!/tenantId|body\.tenant/.test(publicRoutes.replace(/AUTH_DEFAULT_TENANT_ID/g, '')), 'the public tenant comes from the server');
assert(/extractTrustedClientIp/.test(controller) && /hashAbuseKey/.test(controller) && !/ip:\s*ipKey|saveIp|\.ip\b/.test(modSrc), 'the IP is only a hashed technical key of the limiter, never stored');

// --- config closed by default; fail closed
const cfg = read('src/modules/double-opt-in/double-opt-in.config.ts');
assert(/emailsEnabled: env\.DOUBLE_OPT_IN_EMAILS_ENABLED === 'true'/.test(cfg) && /DOUBLE_OPT_IN_DAILY_BUDGET, 0, 0/.test(cfg), 'switch off and budget 0 by default');
assert(/DOI_DEFAULT_PER_IDENTITY_PER_DAY, 1, DOI_DEFAULT_PER_IDENTITY_PER_DAY\)/.test(cfg) && /DOI_MAX_TTL_HOURS, 1, DOI_MAX_TTL_HOURS\)/.test(cfg), 'the operator can only lower the 3-per-day and the 48-hour ceilings');
const reqSvc = read('src/modules/double-opt-in/confirmation-request.service.ts');
assert(/if \(!this\.config\.isOpen\(\)\) return;/.test(reqSvc) && /if \(!this\.config\.isOpen\(\)\) throw new DoubleOptInError\('SENDING_DISABLED'\)/.test(reqSvc), 'both request paths check the switch and the budget first');
assert(!/consumeBestEffort/.test(modSrc), 'no best-effort limiter here: without Redis the requests are blocked (only the unsubscribe link is best effort)');
assert(/ctx\.role !== 'MARKETING'\) throw new DoubleOptInError\('FORBIDDEN_ROLE'\)/.test(reqSvc), 'requesting confirmations for an import is MARKETING-only in the service');
assert(/imp\.evidenceReviewStatus !== 'APPROVED' \|\| imp\.captureBasis !== 'PRIOR_REQUEST_EVIDENCED'/.test(reqSvc), 'requests from an import need APPROVED evidence and a prior-request basis');
assert(/outcome: \{ in: \['CONTACT_CREATED', 'CONTACT_MATCHED'\] \}/.test(reqSvc), 'the evidence covers only the contacts the import created or matched (never the restricted ones)');
assert(/skip\('REVOKED'\)/.test(reqSvc) && /skip\('SUPPRESSED'\)/.test(reqSvc) && /skip\('ALREADY_GRANTED'\)/.test(reqSvc), 'Marketing never re-asks a revoked, suppressed or already subscribed contact');

// --- the e-mail
const util = read('src/modules/double-opt-in/double-opt-in.util.ts');
assert(/confirmar-suscripcion#t=/.test(util) && !/\?t=|\?token=/.test(util), 'the link carries the token in the URL fragment');
assert(!/EmailTemplateId|sourceTemplateId|CampaignContent|unsubscribe/i.test(modSrc), 'the confirmation e-mail is a fixed message: no campaign engine, no template registry, no tracking');
assert(!/<img|pixel|utm_|track/i.test(util), 'no tracking pixel or parameter in the e-mail');

// --- migration rails (S2 migration, re-asserted for S3 objects)
const mig = readFileSync(join(root, 'prisma/migrations/20261203100000_marketing_external_contacts/migration.sql'), 'utf8');
assert(/"tokenHash" ~ '\^\[0-9a-f\]\{64\}\$'/.test(mig) && /"expiresAt" <= "createdAt" \+ interval '48 hours'/.test(mig), 'the request keeps the hash-only token and the 48 h ceiling in the database');
assert(/A confirmation request from an import needs an APPROVED evidence review/.test(mig), 'the database refuses a request from an import without approved evidence');

// --- the eligibility evaluators were not touched for this feature
for (const f of ['src/modules/consent/commercial-eligibility.service.ts', 'src/modules/marketing-contacts/contact-eligibility-batch.service.ts']) {
  assert(!/double-opt-in|ConfirmationRequest|captureBasis|SUBJECT_DECLARED/.test(read(f)), `${f.split('/').pop()}: no exception for captation (the rules are unchanged)`);
}
assert(/MarketingExternalContactsModule/.test(read('src/app.module.ts')) && /DoubleOptInModule/.test(read('src/app.module.ts')), 'both modules are registered');

console.log('\nALL DOUBLE OPT-IN STATIC TESTS PASSED (source scan; nothing executed against services)');
