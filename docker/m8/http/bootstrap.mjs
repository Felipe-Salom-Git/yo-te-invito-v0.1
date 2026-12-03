// M8-S3 — cuentas y tenants ficticios para las suites HTTP (SQL directo en la base M8). Idempotente.
import { sql, lit, scryptHash, PASS } from './lib.mjs';

const tenants = [['tenant-demo', 'Tenant A (demo)'], ['m8-tenant-b', 'Tenant B']];
for (const [id, name] of tenants) {
  sql(`INSERT INTO "Tenant"(id,name,"updatedAt") VALUES (${lit(id)},${lit(name)},now()) ON CONFLICT (id) DO NOTHING`);
}
const accounts = [
  // id, tenant, rol, email
  ['m8u_adminA', 'tenant-demo', 'ADMIN', 'admin.a@m8-test.invalid'],
  ['m8u_adminA2', 'tenant-demo', 'ADMIN', 'admin.a2@m8-test.invalid'],
  ['m8u_adminB', 'm8-tenant-b', 'ADMIN', 'admin.b@m8-test.invalid'],
  ['m8u_producerA', 'tenant-demo', 'PRODUCER_OWNER', 'producer.a@m8-test.invalid'],
  ['m8u_gastroA', 'tenant-demo', 'GASTRO_OWNER', 'gastro.a@m8-test.invalid'],
  ['m8u_hotelA', 'tenant-demo', 'HOTEL_OWNER', 'hotel.a@m8-test.invalid'],
  ['m8u_referrerA', 'tenant-demo', 'REFERRER', 'referrer.a@m8-test.invalid'],
  ['m8u_scannerA', 'tenant-demo', 'SCANNER', 'scanner.a@m8-test.invalid'],
  ['m8u_userA', 'tenant-demo', 'USER', 'user.a@m8-test.invalid'],
  ['m8u_userB', 'm8-tenant-b', 'USER', 'user.b@m8-test.invalid'],
];
for (const [id, tenant, role, email] of accounts) {
  sql(`INSERT INTO "User"(id,"tenantId","firstName","lastName",role,status,email,"emailVerified","passwordHash","updatedAt")
       VALUES (${lit(id)},${lit(tenant)},'M8',${lit(role)},${lit(role)}::"Role",'ACTIVE',${lit(email)},now(),${lit(scryptHash(PASS))},now())
       ON CONFLICT (id) DO UPDATE SET "passwordHash"=EXCLUDED."passwordHash","status"='ACTIVE',"sessionsRevokedAt"=NULL`);
}
console.log(`bootstrap OK: ${tenants.length} tenants, ${accounts.length} cuentas`);
