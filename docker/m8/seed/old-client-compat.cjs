'use strict';
// M8-MIG-7: el cliente Prisma del schema ANTERIOR (5c854f9) opera sobre la base ya migrada (schema nuevo).
const path = require('path');
const url = process.env.DATABASE_URL || '';
if (!/127\.0\.0\.1:55432\/yti_m8_test_/.test(url)) { console.error('ABORTADO: no es una base M8'); process.exit(1); }
const { PrismaClient, Prisma } = require(path.resolve('node_modules/.m8-ref-client'));
const prisma = new PrismaClient({ datasources: { db: { url } } });
(async () => {
  let ok = 0; const bad = [];
  for (const m of Prisma.dmmf.datamodel.models) {
    try { await prisma[m.name[0].toLowerCase() + m.name.slice(1)].findMany({ take: 2 }); ok++; } catch (e) { bad.push(m.name + ': ' + String(e.message).split('\n').slice(-1)[0].slice(0, 100)); }
  }
  console.log(`lecturas con el cliente anterior: ${ok}/${Prisma.dmmf.datamodel.models.length} modelos OK`, bad.length ? bad : '');
  const t = await prisma.tenant.findFirst();
  const u = await prisma.user.create({ data: { id: 'm8_oldclient_user', tenantId: t.id, firstName: 'Cliente', lastName: 'Anterior', role: 'USER', status: 'ACTIVE', email: 'oldclient@m8-test.invalid' } });
  await prisma.auditLog.create({ data: { tenantId: t.id, actorId: u.id, actorRole: 'USER', action: 'USER_CREATED', entityType: 'User', entityId: u.id } }).then(() => console.log('escritura User + AuditLog con cliente anterior: OK')).catch((e) => console.log('AuditLog:', String(e.message).split('\n').slice(-1)[0].slice(0, 160)));
  await prisma.user.delete({ where: { id: u.id } }).catch(() => {});
  await prisma.$disconnect();
})().catch((e) => { console.error(String(e).slice(0, 300)); process.exit(1); });
