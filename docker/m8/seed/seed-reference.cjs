'use strict';
/**
 * M8 — Sembrador determinista de datos FICTICIOS para la base de referencia (schema de 5c854f9, 116 migraciones).
 * Usa el cliente Prisma generado del schema ANTERIOR a Marketing (apps/api/node_modules/.m8-ref-client), nunca el nuevo.
 * Guiado por el DMMF: recorre los modelos en orden de dependencia, genera valores deterministas por tipo, reparte
 * las filas entre tenants y respeta claves foráneas simples y compuestas. Las filas que violen una restricción se
 * omiten y se informan (no se fuerza nada). Solo escribe en 127.0.0.1:55432/yti_m8_test_*.
 * Uso (cwd = apps/api): node ../../docker/m8/seed/seed-reference.cjs [salida.json]
 */
const path = require('path');
const fs = require('fs');

const url = process.env.DATABASE_URL || '';
if (!/^postgresql:\/\/[^@]+@127\.0\.0\.1:55432\/yti_m8_test_[a-z0-9_]+(\?.*)?$/.test(url)) {
  console.error('SEED ABORTADO: DATABASE_URL no es una base de pruebas de M8');
  process.exit(1);
}
const { PrismaClient, Prisma } = require(path.resolve('node_modules/.m8-ref-client'));
const prisma = new PrismaClient({ datasources: { db: { url } } });

const models = Prisma.dmmf.datamodel.models;
const enums = Object.fromEntries(Prisma.dmmf.datamodel.enums.map((e) => [e.name, e.values.map((v) => v.name)]));
const byName = Object.fromEntries(models.map((m) => [m.name, m]));
const lower = (s) => s[0].toLowerCase() + s.slice(1);
const BASE = Date.UTC(2026, 0, 1, 15, 0, 0);
const COUNTS = { Tenant: 3, User: 30, AuditLog: 30 };
const DEFAULT_COUNT = 6;
const SKIP = new Set(); // sin exclusiones: se siembran todas las tablas posibles

// Orden topológico por relaciones obligatorias (las opcionales se resuelven si el padre ya existe).
function requiredParents(m) {
  return m.fields.filter((f) => f.kind === 'object' && f.relationFromFields?.length && f.isRequired).map((f) => f.type);
}
const order = [];
const state = new Map();
function visit(name) {
  if (state.get(name) === 2) return;
  if (state.get(name) === 1) return; // ciclo: se rompe
  state.set(name, 1);
  for (const p of requiredParents(byName[name])) if (p !== name) visit(p);
  state.set(name, 2);
  order.push(name);
}
models.forEach((m) => visit(m.name));

const created = {}; // modelo -> filas creadas
const report = {};
let counter = 0;

function hex64(n) { return (n.toString(16).padStart(8, '0')).repeat(8); }

function scalarValue(model, f, i) {
  const n = ++counter;
  const nm = f.name.toLowerCase();
  if (f.kind === 'enum') {
    const vals = enums[f.type];
    return vals[(i + n) % vals.length];
  }
  switch (f.type) {
    case 'String':
      if (nm.includes('email')) return `${lower(model)}.${i}.${n}@m8-test.invalid`;
      if (nm.includes('phone')) return `+54911${String(10000000 + n).slice(0, 8)}`;
      if (nm.includes('passwordhash')) return 'm8-not-a-real-hash';
      if (nm.endsWith('hash') || nm.includes('tokenhash')) return hex64(n);
      if (nm.includes('url') || nm.includes('image') || nm.includes('logo')) return `https://m8-test.invalid/${lower(model)}/${i}/${n}`;
      if (nm === 'currency') return 'ARS';
      if (nm.includes('slug')) return `${lower(model)}-${i}-${n}`;
      if (nm.includes('title') || nm.includes('name')) return `M8 ${model} ${i}`;
      return `m8-${lower(model)}-${f.name}-${i}-${n}`;
    case 'Int': return 100 * ((i % 5) + 1);
    case 'BigInt': return BigInt(100000 * ((i % 7) + 1)); // centavos
    case 'Float': return 1.5 + (i % 3);
    case 'Decimal': return new Prisma.Decimal(`${1 + (i % 4)}.25`);
    case 'Boolean': return i % 2 === 0;
    case 'DateTime': {
      const d = BASE + (i + 1) * 3 * 86400000 + (n % 1000) * 1000;
      return new Date(/(expires|until|ends|end|due)/.test(nm) ? d + 90 * 86400000 : d);
    }
    case 'Json': return {};
    case 'Bytes': return Buffer.from('m8');
    default: return undefined;
  }
}

function pickParent(parentName, tenantId, i) {
  const rows = created[parentName] || [];
  if (!rows.length) return null;
  const same = tenantId ? rows.filter((r) => r.tenantId === tenantId) : [];
  const pool = same.length ? same : rows;
  return pool[i % pool.length];
}

async function seedModel(name) {
  const m = byName[name];
  const n = COUNTS[name] ?? DEFAULT_COUNT;
  created[name] = [];
  report[name] = { requested: n, created: 0, failed: 0, firstError: null };
  const hasTenant = m.fields.some((f) => f.name === 'tenantId' && f.kind === 'scalar');
  const tenants = created.Tenant || [];
  const relByFromField = {};
  for (const f of m.fields.filter((x) => x.kind === 'object' && x.relationFromFields?.length)) f.relationFromFields.forEach((ff) => (relByFromField[ff] = f));
  for (let i = 0; i < n; i++) {
    const row = {};
    let tenantId = null;
    if (hasTenant && tenants.length) { tenantId = tenants[i % tenants.length].id; row.tenantId = tenantId; }
    let skip = false;
    for (const rel of m.fields.filter((x) => x.kind === 'object' && x.relationFromFields?.length)) {
      if (rel.relationFromFields.length === 1 && rel.relationFromFields[0] === 'tenantId') continue;
      const optional = !rel.isRequired;
      if (optional && i % 2 === 1) continue; // casos límite: relaciones opcionales vacías en filas alternas
      const parent = rel.type === name ? null : pickParent(rel.type, row.tenantId ?? tenantId, i);
      if (!parent) { if (!optional) skip = true; continue; }
      rel.relationFromFields.forEach((ff, k) => { row[ff] = parent[rel.relationToFields[k]]; });
    }
    if (skip) { report[name].failed++; report[name].firstError ??= 'sin padre disponible'; continue; }
    for (const f of m.fields) {
      if (f.kind === 'object' || f.isReadOnly && !relByFromField[f.name]) continue;
      if (row[f.name] !== undefined) continue;
      if (f.isUpdatedAt) continue;
      if (relByFromField[f.name]) continue; // FK: solo la fija la relación (nunca un valor inventado)
      if (f.isList) continue;
      if (f.isId && f.hasDefaultValue) { if (f.type === 'String') row[f.name] = `m8_${name}_${i}`; continue; }
      if (f.isId) { row[f.name] = `m8_${name}_${i}`; continue; }
      if (f.hasDefaultValue && !f.isUnique) continue;
      if (!f.isRequired && i % 2 === 1) continue;
      const v = scalarValue(name, f, i);
      if (v !== undefined) row[f.name] = v;
    }
    if (name === 'User') { const roles = ['ADMIN', 'USER', 'USER', 'PRODUCER', 'GASTRO', 'SCANNER'].filter((r) => enums.Role.includes(r)); row.role = roles[i % roles.length]; }
    try {
      const rec = await prisma[lower(name)].create({ data: row });
      created[name].push(rec);
      report[name].created++;
    } catch (e) {
      report[name].failed++;
      report[name].firstError ??= String(e.message || e).split('\n').filter(Boolean).slice(-1)[0].slice(0, 160);
    }
  }
}

(async () => {
  for (const name of order) { if (!SKIP.has(name)) await seedModel(name); }
  const total = Object.values(report).reduce((a, r) => a + r.created, 0);
  const ok = Object.values(report).filter((r) => r.created > 0).length;
  const out = { models: models.length, modelsWithRows: ok, rows: total, report };
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2));
  console.log(`SEED: ${total} filas en ${ok}/${models.length} modelos`);
  const empty = Object.entries(report).filter(([, r]) => r.created === 0).map(([k, r]) => `${k}(${r.firstError})`);
  if (empty.length) console.log('Sin filas: ' + empty.join('; ').slice(0, 1500));
  await prisma.$disconnect();
})().catch(async (e) => { console.error('SEED ERROR', String(e).slice(0, 300)); await prisma.$disconnect(); process.exit(1); });
