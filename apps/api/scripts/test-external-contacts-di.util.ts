/**
 * M5.2 — Dependency-injection wiring check of the captation module over the COMPILED output (`tsx` does not emit decorator metadata).
 * A constructor parameter typed with an interface / `Pick<>` would compile and then make the API fail to start (H-1 of M5).
 * Requires: pnpm --filter api run build. Run: pnpm --filter api run test:external-contacts-di
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import 'reflect-metadata';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const dist = join(__dirname, '..', 'dist', 'src', 'modules');
const distAlt = join(__dirname, '..', 'dist', 'modules');
const base = existsSync(dist) ? dist : distAlt;
assert(existsSync(base), 'the compiled output exists (run the API build first)');

const load = (rel: string) => require(join(base, 'marketing-external-contacts', rel));
const targets: Array<[string, string]> = [
  ['external-contacts.service', 'ExternalContactsService'],
  ['contact-import.service', 'ContactImportService'],
  ['contact-import-history.service', 'ContactImportHistoryService'],
  ['external-contact-lookup.service', 'ExternalContactLookupService'],
  ['external-contacts.controller', 'ExternalContactsController'],
  ['external-contacts.controller', 'ContactImportsController'],
];
// M5.2-S3: the double opt-in module.
const doiTargets: Array<[string, string]> = [
  ['confirmation-request.service', 'ConfirmationRequestService'],
  ['double-opt-in-confirm.service', 'DoubleOptInConfirmService'],
  ['double-opt-in.controller', 'PublicSubscriptionsController'],
  ['double-opt-in.controller', 'ConfirmationRequestsController'],
];
for (const [file, name] of doiTargets) {
  const cls = require(join(base, 'double-opt-in', file))[name];
  const params = (Reflect.getMetadata('design:paramtypes', cls) ?? []) as unknown[];
  assert(params.length > 0 && params.every((p) => typeof p === 'function' && p !== Object), `${name}: every constructor parameter is an injectable class (${params.length})`);
}
{
  const doi = require(join(base, 'double-opt-in', 'double-opt-in.module')).DoubleOptInModule;
  const names = ((Reflect.getMetadata('providers', doi) ?? []) as Array<{ name: string }>).map((p) => p.name);
  for (const needed of ['ConfirmationRequestService', 'DoubleOptInConfirmService', 'DoubleOptInConfigService', 'MarketingAudit', 'MarketingGuard']) assert(names.includes(needed), `the double opt-in module provides ${needed}`);
  const imps = ((Reflect.getMetadata('imports', doi) ?? []) as Array<{ name: string }>).map((m) => m.name);
  assert(['ConsentModule', 'ContactsModule', 'AuthModule', 'MarketingExternalContactsModule'].every((m) => imps.includes(m)), 'the double opt-in module imports consent, contacts, auth and the external-contacts lookup');
}
for (const [file, name] of targets) {
  const cls = load(file)[name];
  const params = (Reflect.getMetadata('design:paramtypes', cls) ?? []) as unknown[];
  assert(params.length > 0 && params.every((p) => typeof p === 'function' && p !== Object), `${name}: every constructor parameter is an injectable class (${params.length})`);
}

const mod = load('marketing-external-contacts.module').MarketingExternalContactsModule;
const providers = (Reflect.getMetadata('providers', mod) ?? []) as Array<{ name: string }>;
const names = providers.map((p) => p.name);
for (const needed of ['ExternalContactsService', 'ContactImportService', 'ContactImportHistoryService', 'ExternalContactLookupService', 'ExternalContactsConfigService', 'MarketingAudit', 'MarketingGuard']) {
  assert(names.includes(needed), `the module provides ${needed}`);
}
const imports = ((Reflect.getMetadata('imports', mod) ?? []) as Array<{ name: string }>).map((m) => m.name);
assert(imports.includes('ContactsModule') && imports.includes('AuthModule'), 'the module imports ContactsModule (capture) and AuthModule (guards)');
console.log('\nALL EXTERNAL CONTACTS DI TESTS PASSED (compiled metadata; the application was NOT started)');
