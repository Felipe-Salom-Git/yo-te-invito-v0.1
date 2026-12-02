/**
 * M5 — Static check of the NestJS dependency-injection wiring of the campaign modules. `@nestjs/testing` is not a dependency (and
 * nothing may be installed), and booting the real application needs PostgreSQL, so this reads the decorator metadata: every
 * constructor parameter of every provider and controller must be provided by its module, exported by an imported module or by a
 * GLOBAL module (or be @Optional). The metadata is emitted by `tsc` (NOT by tsx/esbuild), so it checks the COMPILED output of the API.
 * It does NOT replace booting the API against real services (NO EJECUTADO).
 * Run: pnpm --filter api run build && pnpm --filter api run test:marketing-campaigns-di
 */
import 'reflect-metadata';

const load = (rel: string): any => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('../dist/' + rel);
  } catch {
    console.error('FAIL: dist/' + rel + ' not found: run "pnpm --filter api run build" first');
    process.exit(1);
  }
};
const { EmailModule } = load('email/email.module');
const { PrismaModule } = load('prisma/prisma.module');
const { RateLimitModule } = load('common/rate-limit/rate-limit.module');
const { ConsentModule } = load('modules/consent/consent.module');
const { MarketingCampaignsModule } = load('modules/marketing-campaigns/marketing-campaigns.module');
const { MarketingContactsModule } = load('modules/marketing-contacts/marketing-contacts.module');
const { MarketingPreferencesModule } = load('modules/marketing-preferences/marketing-preferences.module');
const { AppModule } = load('app.module');

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

type Token = unknown;
const meta = (key: string, target: object): any[] => (Reflect.getMetadata(key, target) as any[] | undefined) ?? [];
const tokenOf = (p: any): Token => (p && typeof p === 'object' && 'provide' in p ? p.provide : p);
const label = (t: any) => (typeof t === 'function' ? t.name : String(t?.description ?? t));
const GLOBALS = [RateLimitModule, PrismaModule, EmailModule];
const isModule = (x: any) => typeof x === 'function' && (Reflect.hasMetadata('providers', x) || Reflect.hasMetadata('imports', x) || Reflect.hasMetadata('exports', x) || Reflect.hasMetadata('controllers', x));

function exportsOf(mod: any, seen = new Set<any>()): Token[] {
  if (seen.has(mod)) return [];
  seen.add(mod);
  return meta('exports', mod).flatMap((e) => (isModule(e) ? exportsOf(e, seen) : [tokenOf(e)]));
}

function available(mod: any): Set<Token> {
  const set = new Set<Token>(meta('providers', mod).map(tokenOf));
  for (const imported of meta('imports', mod)) for (const t of exportsOf(imported)) set.add(t);
  for (const g of GLOBALS) for (const t of exportsOf(g)) set.add(t);
  return set;
}

function check(mod: any): number {
  const have = available(mod);
  const classes = [...meta('providers', mod).filter((p) => typeof p === 'function'), ...meta('controllers', mod)];
  let params = 0;
  for (const cls of classes) {
    const types: any[] = Reflect.getMetadata('design:paramtypes', cls) ?? [];
    const injected: Array<{ index: number; param: Token }> = Reflect.getMetadata('self:paramtypes', cls) ?? [];
    const optional: number[] = Reflect.getMetadata('optional:paramtypes', cls) ?? [];
    types.forEach((type, index) => {
      const token = injected.find((i) => i.index === index)?.param ?? type;
      params += 1;
      assert(optional.includes(index) || have.has(token), mod.name + ' → ' + cls.name + '(#' + index + ' ' + label(token) + ') is resolvable');
    });
  }
  return params;
}

const checked = [MarketingCampaignsModule, MarketingPreferencesModule, MarketingContactsModule, ConsentModule, RateLimitModule].map(check);
assert(checked[0] > 40, 'the campaign module has its whole dependency graph checked (' + checked[0] + ' constructor parameters)');
const app = meta('imports', AppModule);
assert(app.includes(MarketingCampaignsModule) && app.includes(RateLimitModule) && app.includes(MarketingPreferencesModule), 'AppModule registers the rate limiter, the campaigns and the preferences modules');
console.log('\nALL DI WIRING CHECKS PASSED (decorator metadata of the compiled output; the real application was NOT booted)');
