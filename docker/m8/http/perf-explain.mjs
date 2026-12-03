// M8-S4 — H-17/H-18: EXPLAIN (ANALYZE, BUFFERS) de los conteos por fecha con volumen, SIN y CON los índices propuestos (solo en la base perf desechable).
import { sql } from './lib.mjs';
const DBP = 'yti_m8_test_perf';
const Q = (q) => sql(q, DBP);
const run = (label, query) => {
  const out = Q(`EXPLAIN (ANALYZE, BUFFERS, SUMMARY) ${query}`).split('\n');
  const time = (out.find((l) => /Execution Time/.test(l)) ?? '').replace(/.*: /, '');
  const scans = out.filter((l) => /Scan|Aggregate|Sort/.test(l)).map((l) => l.trim().replace(/\s+\(cost.*$/, '').replace(/->\s*/, '')).slice(0, 4).join(' > ');
  const buf = (out.find((l) => /Buffers: shared/.test(l)) ?? '').trim().slice(0, 70);
  console.log(`  ${label.padEnd(44)} ${time.padEnd(12)} ${scans.slice(0, 110)}`);
  return { label, time, scans, buf };
};
const dateCols = { CommercialConsentEvent: 'occurredAt', UserFavorite: 'createdAt', GastroDiscountClaim: 'createdAt', ActivityCouponClaim: 'createdAt', UserExpectedEvent: 'createdAt', Review: 'createdAt' };
const queries = [];
for (const [t, col] of Object.entries(dateCols)) for (const [lab, iv] of [['30d', '30 days'], ['12m', '365 days']]) {
  queries.push([`${t} ${lab} (tenant perf-a)`, `SELECT count(*) FROM "${t}" WHERE "tenantId"='perf-a' AND "${col}" >= now() - interval '${iv}' AND "${col}" < now()`]);
}
queries.push(['Libro: eventos por acción 30d (GROUP BY)', `SELECT action, count(*) FROM "CommercialConsentEvent" WHERE "tenantId"='perf-a' AND "occurredAt" >= now() - interval '30 days' GROUP BY action`]);
queries.push(['Libro: fechas del período 12m (lectura de filas, tope 50.000)', `SELECT "occurredAt", action FROM "CommercialConsentEvent" WHERE "tenantId"='perf-a' AND "occurredAt" >= now() - interval '365 days' LIMIT 50001`]);
queries.push(['Contactos: altas 30d', `SELECT count(*) FROM "Contact" WHERE "tenantId"='perf-a' AND "deletedAt" IS NULL AND "anonymizedAt" IS NULL AND "createdAt" >= now() - interval '30 days'`]);
queries.push(['Contactos: ciudades (GROUP BY, tope)', `SELECT city, count(*) FROM "Contact" WHERE "tenantId"='perf-a' AND "deletedAt" IS NULL AND city IS NOT NULL GROUP BY city ORDER BY city LIMIT 5001`]);
queries.push(['CRM: email por prefijo (LIKE perf1%)', `SELECT count(*) FROM "ContactIdentity" WHERE "tenantId"='perf-a' AND type='EMAIL' AND "valueNormalized" LIKE 'perf1%'`]);
queries.push(['CRM: nombre ILIKE %contacto 19%', `SELECT count(*) FROM "Contact" WHERE "tenantId"='perf-a' AND "fullName" ILIKE '%contacto 19%'`]);
queries.push(['CRM: externos con captura (EXISTS interacción)', `SELECT count(*) FROM "Contact" c WHERE c."tenantId"='perf-a' AND c."linkedUserId" IS NULL AND EXISTS (SELECT 1 FROM "ContactInteraction" i WHERE i."contactId"=c.id AND i."sourceChannel" IN ('MARKETING_MANUAL','MARKETING_IMPORT','PUBLIC_SIGNUP'))`]);
queries.push(['Elegibilidad por lotes: último evento por contacto (1.000)', `SELECT DISTINCT ON ("contactId") "contactId", action FROM "CommercialConsentEvent" WHERE "tenantId"='perf-a' AND channel='EMAIL' AND "contactId" IN (SELECT id FROM "Contact" WHERE "tenantId"='perf-a' LIMIT 1000) ORDER BY "contactId", "streamSeq" DESC`]);

console.log('\n== SIN índices nuevos (estado actual) ==');
const before = queries.map(([l, q]) => run(l, q));
console.log('\n== Creando los índices propuestos en la base perf (solo para medir) ==');
const idx = [
  ['CommercialConsentEvent', 'occurredAt'], ['UserFavorite', 'createdAt'], ['GastroDiscountClaim', 'createdAt'],
  ['ActivityCouponClaim', 'createdAt'], ['UserExpectedEvent', 'createdAt'], ['Review', 'createdAt'],
];
for (const [t, col] of idx) {
  const t0 = Date.now();
  Q(`CREATE INDEX IF NOT EXISTS "m8_${t}_tenant_${col}_idx" ON "${t}" ("tenantId", "${col}")`);
  const size = Q(`SELECT pg_size_pretty(pg_relation_size('"m8_${t}_tenant_${col}_idx"'))`);
  console.log(`  índice (${t}.tenantId, ${col}): creado en ${Date.now() - t0} ms, tamaño ${size}`);
}
Q('ANALYZE');
console.log('\n== CON índices propuestos ==');
const after = queries.map(([l, q]) => run(l, q));
console.log('\n== Resumen (ms) ==');
const ms = (x) => Number((x.match(/([\d.]+) ms/) ?? [])[1] ?? NaN);
for (let i = 0; i < queries.length; i++) console.log(`  ${queries[i][0].padEnd(60)} ${String(ms(before[i].time)).padStart(8)} -> ${String(ms(after[i].time)).padStart(8)}`);
console.log('\nTablas:', Q(`SELECT string_agg(relname||'='||pg_size_pretty(pg_total_relation_size(oid)), ', ') FROM pg_class WHERE relname IN ('CommercialConsentEvent','UserFavorite','GastroDiscountClaim','ActivityCouponClaim','UserExpectedEvent','Review','Contact')`));
