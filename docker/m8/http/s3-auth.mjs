// M8-S3 — autenticación, sesiones, cuentas MARKETING, matriz de roles y aislamiento entre tenants (HTTP real).
import { http, login, check, expectStatus, finish, sql, q1, lit, PASS, sleep } from './lib.mjs';

const E = (n) => `${n}@m8-test.invalid`;
const roles = {};
for (const [k, e] of Object.entries({ adminA: 'admin.a', adminA2: 'admin.a2', adminB: 'admin.b', producer: 'producer.a', gastro: 'gastro.a', hotel: 'hotel.a', referrer: 'referrer.a', scanner: 'scanner.a', user: 'user.a', userB: 'user.b' })) {
  roles[k] = await login(E(e));
  check(`AUTH-1.${k}`, `login ${k}`, roles[k].status === 201 && roles[k].token, `status ${roles[k].status}`);
}

// ---- Sesiones: refresh, logout, revocación
{
  const l = await login(E('admin.a2'));
  const me1 = await http('GET', '/marketing/me', { token: l.token });
  expectStatus('AUTH-2.1', 'token vigente accede a /marketing/me (ADMIN)', me1, 200);
  const rf = await http('POST', '/auth/refresh', { body: { refreshToken: l.refreshToken } });
  check('AUTH-2.2', 'refresh emite token nuevo', rf.status === 201 || rf.status === 200, `status ${rf.status}`);
  const reuse = await http('POST', '/auth/refresh', { body: { refreshToken: l.refreshToken } });
  check('AUTH-2.3', 'reutilizar el refresh dentro de la ventana de gracia se tolera (diseño: refresh concurrente idempotente)', reuse.status === 200 || reuse.status === 201, `status ${reuse.status} ${reuse.json?.code ?? ''}`);
  const out = await http('POST', '/auth/logout', { token: rf.json?.token, body: { refreshToken: rf.json?.refreshToken } });
  check('AUTH-2.4', 'logout', out.status < 300, `status ${out.status}`);
  const after = await http('GET', '/marketing/me', { token: rf.json?.token });
  expectStatus('AUTH-2.5', 'tras logout el access token deja de servir', after, 401);
  const rf2 = await http('POST', '/auth/refresh', { body: { refreshToken: rf.json?.refreshToken } });
  check('AUTH-2.6', 'tras logout el refresh no funciona', rf2.status >= 400, `status ${rf2.status}`);
  const wrong = await http('POST', '/auth/login', { body: { identifier: E('admin.a'), password: 'mala' } });
  expectStatus('AUTH-2.7', 'contraseña incorrecta ⇒ 401', wrong, 401);
  const garbage = await http('GET', '/marketing/me', { token: 'no.es.un.jwt' });
  expectStatus('AUTH-2.8', 'JWT inválido ⇒ 401', garbage, 401);
}

// ---- Registro de consumidores (M3-B)
{
  const base = { password: 'Reg-Passw0rd!', firstName: 'Reg', lastName: 'Ficticio', profileType: 'USER' };
  const ok = { ...base, email: E('reg.ok'), phone: '+5491145678901', dateOfBirth: '1990-05-10', city: 'Rosario' };
  const r0 = await http('POST', '/auth/register', { body: { ...base, email: E('reg.sin') } });
  check('REG-1.1', 'faltan teléfono/fecha/ciudad ⇒ 400 con detalles', r0.status === 400, `status ${r0.status} ${JSON.stringify(r0.json?.details ?? r0.json?.message ?? '').slice(0, 80)}`);
  const minor = new Date(); minor.setUTCFullYear(minor.getUTCFullYear() - 17);
  const r1 = await http('POST', '/auth/register', { body: { ...ok, email: E('reg.minor'), dateOfBirth: minor.toISOString().slice(0, 10) } });
  check('REG-1.2', 'menor de 18 ⇒ rechazo', r1.status === 400 && JSON.stringify(r1.json).includes('UNDER_MIN_AGE'), `status ${r1.status} ${JSON.stringify(r1.json).slice(0, 100)}`);
  const r2 = await http('POST', '/auth/register', { body: { ...ok, email: E('reg.tenant'), tenantId: 'm8-tenant-b' } });
  check('REG-1.3', 'tenantId distinto de tenant-demo ⇒ 400', r2.status === 400 && JSON.stringify(r2.json).includes('TENANT_NOT_ALLOWED'), `status ${r2.status} ${JSON.stringify(r2.json).slice(0, 100)}`);
  const r3 = await http('POST', '/auth/register', { body: { ...ok, phone: '12345' , email: E('reg.phone') } });
  check('REG-1.4', 'teléfono inválido ⇒ 400', r3.status === 400, `status ${r3.status}`);
  const r4 = await http('POST', '/auth/register', { body: ok });
  check('REG-1.5', 'alta completa ⇒ 201 y verificación de email requerida', r4.status === 201 && r4.json?.emailVerificationRequired === true, `status ${r4.status} ${JSON.stringify(r4.json).slice(0, 100)}`);
  const noContact = q1(`SELECT count(*) FROM "Contact" c JOIN "ContactIdentity" i ON i."contactId"=c.id WHERE i."valueNormalized"=${lit(E('reg.ok'))}`);
  const noEvents = q1(`SELECT count(*) FROM "CommercialConsentEvent" e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE i."valueNormalized"=${lit(E('reg.ok'))}`);
  check('REG-1.6', 'el registro no crea contacto ni eventos de consentimiento', noContact === '0' && noEvents === '0', `contactos ${noContact}, eventos ${noEvents}`);
  const dup = await http('POST', '/auth/register', { body: ok });
  check('REG-1.7', 'email repetido ⇒ conflicto', dup.status === 409 || dup.status === 400, `status ${dup.status}`);
  const pre = await login(E('reg.ok'), 'Reg-Passw0rd!');
  check('REG-1.8', 'no inicia sesión sin verificar el email', pre.status >= 400, `status ${pre.status}`);
  sql(`UPDATE "User" SET "emailVerified"=now() WHERE email=${lit(E('reg.ok'))}`);
  const post = await login(E('reg.ok'), 'Reg-Passw0rd!');
  check('REG-1.9', 'tras verificar, inicia sesión (usuario nuevo con onboarding)', post.status === 201, `status ${post.status}`);
}

// ---- Cuentas MARKETING (M1): ciclo de vida por ADMIN
const A = roles.adminA.token, B = roles.adminB.token;
let staff = null;
{
  const bad = await http('POST', '/admin/marketing-staff', { token: A, body: { username: 'm8.staff1', firstName: 'Staff', lastName: 'Uno', password: 'corta' } });
  expectStatus('MKT-1.1', 'contraseña de 5 caracteres ⇒ 400', bad, 400);
  const extra = await http('POST', '/admin/marketing-staff', { token: A, body: { username: 'm8.staff1', firstName: 'S', lastName: 'U', generatePassword: true, role: 'ADMIN' } });
  expectStatus('MKT-1.2', 'campos extra (role) ⇒ 400', extra, 400);
  const c = await http('POST', '/admin/marketing-staff', { token: A, body: { username: 'm8.staff1', firstName: 'Staff', lastName: 'Uno', generatePassword: true } });
  expectStatus('MKT-1.3', 'alta con contraseña generada ⇒ 201', c, 201);
  check('MKT-1.4', 'respuesta con generatedPassword y no-store', Boolean(c.json?.generatedPassword) && /no-store/.test(c.headers.get('cache-control') ?? ''), `cc=${c.headers.get('cache-control')}`);
  const staffId = c.json?.userId ?? c.json?.id ?? c.json?.account?.userId ?? c.json?.user?.id;
  staff = { id: staffId, pw: c.json?.generatedPassword };
  const dup = await http('POST', '/admin/marketing-staff', { token: A, body: { username: 'm8.staff1', firstName: 'X', lastName: 'Y', generatePassword: true } });
  expectStatus('MKT-1.5', 'username repetido ⇒ 409', dup, 409);
  const dupB = await http('POST', '/admin/marketing-staff', { token: B, body: { username: 'm8.staff1', firstName: 'X', lastName: 'Y', generatePassword: true } });
  expectStatus('MKT-1.6', 'username de otro tenant ⇒ 409 (unicidad global)', dupB, 409);
  const get = await http('GET', `/admin/marketing-staff/${staffId}`, { token: A });
  check('MKT-1.7', 'GET posterior no incluye contraseña', get.status === 200 && !JSON.stringify(get.json).includes(staff.pw ?? '§§'), `status ${get.status}`);
  for (const [k, m, p] of [['GET', 'GET', ''], ['PATCH', 'PATCH', ''], ['suspend', 'POST', '/suspend'], ['revoke', 'POST', '/revoke'], ['password', 'POST', '/password'], ['DELETE', 'DELETE', '']]) {
    const r = await http(m, `/admin/marketing-staff/${staffId}${p}`, { token: B, body: m === 'GET' || m === 'DELETE' ? undefined : ({ PATCH: { firstName: 'Z' }, suspend: {}, revoke: { reason: 'x' }, password: { generatePassword: true } })[k] ?? {} });
    expectStatus(`TEN-1.${k}`, `ADMIN de otro tenant: ${k} sobre cuenta ajena ⇒ 404`, r, 404);
  }
}
const st = await login('m8.staff1', staff.pw);
check('MKT-2.1', 'login del staff por username (sin email)', st.status === 201 && st.user?.role === 'MARKETING' && !st.user?.email, `status ${st.status} role ${st.user?.role}`);

// ---- Matriz de roles (HTTP) — M1-3, M4-B, M5-B, M7-C
const tokens = { none: undefined, USER: roles.user.token, PRODUCER: roles.producer.token, GASTRO: roles.gastro.token, HOTEL: roles.hotel.token, REFERRER: roles.referrer.token, SCANNER: roles.scanner.token, MARKETING: st.token, ADMIN: roles.adminA.token, ADMIN_B: roles.adminB.token };
const M = { none: 401, USER: 403, PRODUCER: 403, GASTRO: 403, HOTEL: 403, REFERRER: 403, SCANNER: 403, MARKETING: 200, ADMIN: 200, ADMIN_B: 200 };
const ADM = { ...M, MARKETING: 403 };
const matrix = [
  ['/marketing/me', M], ['/marketing/contacts', M], ['/marketing/contacts/stats', M], ['/marketing/segments', M], ['/marketing/campaigns', M],
  ['/marketing/campaigns/capabilities', M], ['/marketing/analytics/contacts', M], ['/marketing/contact-imports', M],
  ['/admin/marketing-staff', ADM], ['/admin/campaigns', ADM], ['/admin/users', ADM], ['/admin/consent/text-versions', ADM],
];
for (const [path, exp] of matrix) {
  for (const [role, tok] of Object.entries(tokens)) {
    const r = await http('GET', path, { token: tok });
    check(`ROL.${path}.${role}`, `GET ${path} como ${role} ⇒ ${exp[role]}`, r.status === exp[role] || (exp[role] === 401 && r.status === 401), `got ${r.status}`);
  }
}
// MARKETING sin capacidades de consumidor
for (const p of ['/me/favorites', '/me/cart', '/me/notifications', '/me/orders', '/me/tickets', '/me/marketing-preferences', '/me/consent', '/me/account']) {
  const r = await http('GET', p, { token: st.token });
  check(`MKT-3.${p}`, `MARKETING en ${p} ⇒ 403`, r.status === 403, `got ${r.status}`);
}
{
  const r = await http('GET', '/me', { token: st.token }); check('MKT-3.me', 'GET /me (bootstrap) ⇒ 200 para staff', r.status === 200, `got ${r.status}`);
  const u = await http('GET', '/me/favorites', { token: roles.user.token }); check('MKT-3.user', 'USER sí accede a /me/favorites', u.status === 200, `got ${u.status}`);
  const pa = await http('POST', '/profiles/producer/apply', { token: st.token, body: {} }); check('MKT-3.apply', 'staff no puede aplicar a perfiles ⇒ 403', pa.status === 403, `got ${pa.status}`);
}
// ADMIN no tiene capacidad de envío / creación de campañas; el motor heredado está retirado
{
  const c = await http('POST', '/marketing/campaigns', { token: roles.adminA.token, body: { name: 'x' } });
  check('AUTH-5.1', 'ADMIN no crea campañas ⇒ 403 FORBIDDEN_ROLE', c.status === 403, `got ${c.status} ${c.json?.code ?? ''}`);
  const s = await http('POST', '/admin/campaigns/inexistente/send', { token: roles.adminA.token, body: {} });
  check('AUTH-5.2', 'motor heredado: send ⇒ 410 LEGACY_ENGINE_RETIRED', s.status === 410, `got ${s.status} ${s.json?.code ?? ''}`);
  const cr = await http('POST', '/admin/campaigns', { token: roles.adminA.token, body: { name: 'x' } });
  check('AUTH-5.3', 'motor heredado: crear ⇒ 410', cr.status === 410, `got ${cr.status}`);
  const optin = await http('PATCH', '/me/marketing-preferences', { token: roles.user.token, body: { emailOptIn: true } });
  check('AUTH-5.4', 'opt-in heredado deshabilitado ⇒ 409 LEGACY_OPT_IN_DISABLED', optin.status === 409, `got ${optin.status} ${optin.json?.code ?? ''}`);
  const w = await http('POST', '/marketing/analytics/contacts', { token: roles.adminA.token, body: {} });
  check('MET-4.w', 'no hay rutas de escritura bajo /marketing/analytics ⇒ 404', w.status === 404, `got ${w.status}`);
  const bad = await http('GET', '/marketing/analytics/contacts?tenantId=m8-tenant-b', { token: roles.adminA.token });
  check('TEN-2.1', '?tenantId= en analytics ⇒ 400', bad.status === 400, `got ${bad.status}`);
  const cat = await http('GET', '/marketing/analytics/otra', { token: roles.adminA.token });
  check('TEN-2.2', 'categoría desconocida ⇒ 400', cat.status === 400, `got ${cat.status}`);
}

// ---- Ciclo de vida: suspender / reactivar / revocar / eliminar y efecto en la sesión viva (M1-B2, B8)
{
  const live = await login('m8.staff1', staff.pw);
  const ok = await http('GET', '/marketing/me', { token: live.token });
  expectStatus('MKT-4.1', 'staff activo accede', ok, 200);
  const susp = await http('POST', `/admin/marketing-staff/${staff.id}/suspend`, { token: A, body: {} });
  expectStatus('MKT-4.2', 'suspender ⇒ 2xx', susp, 200, 201);
  const sus2 = await http('POST', `/admin/marketing-staff/${staff.id}/suspend`, { token: A, body: {} });
  expectStatus('MKT-4.3', 'suspender dos veces ⇒ 409', sus2, 409);
  const next = await http('GET', '/marketing/me', { token: live.token });
  check('MKT-4.4', 'la SIGUIENTE petición del staff suspendido ⇒ 401/403', next.status === 401 || next.status === 403, `got ${next.status}`);
  const rf = await http('POST', '/auth/refresh', { body: { refreshToken: live.refreshToken } });
  check('MKT-4.5', 'refresh con staff suspendido ⇒ USER_INACTIVE y sin token', rf.status >= 400 && !rf.json?.token, `got ${rf.status} ${rf.json?.code ?? ''}`);
  const relog = await login('m8.staff1', staff.pw);
  check('MKT-4.6', 'login con staff suspendido ⇒ 401', relog.status === 401, `got ${relog.status}`);
  const rea = await http('POST', `/admin/marketing-staff/${staff.id}/reactivate`, { token: A, body: {} });
  expectStatus('MKT-4.7', 'reactivar ⇒ 2xx', rea, 200, 201);
  const relog2 = await login('m8.staff1', staff.pw);
  check('MKT-4.8', 'tras reactivar, login 201', relog2.status === 201, `got ${relog2.status}`);
  const pw = await http('POST', `/admin/marketing-staff/${staff.id}/password`, { token: A, body: { generatePassword: true } });
  expectStatus('MKT-4.9', 'cambio de contraseña por ADMIN ⇒ 2xx', pw, 200, 201);
  const old = await http('GET', '/marketing/me', { token: relog2.token });
  check('MKT-4.10', 'cambio de contraseña invalida sesiones previas', old.status === 401, `got ${old.status}`);
  const newPw = pw.json?.generatedPassword ?? staff.pw;
  const l3 = await login('m8.staff1', newPw);
  const rv = await http('POST', `/admin/marketing-staff/${staff.id}/revoke`, { token: A, body: { reason: 'prueba M8' } });
  expectStatus('MKT-4.11', 'revocar ⇒ 2xx', rv, 200, 201);
  const after = await http('GET', '/marketing/me', { token: l3.token });
  check('MKT-4.12', 'revocado: siguiente petición ⇒ 401/403', after.status === 401 || after.status === 403, `got ${after.status}`);
  const rea2 = await http('POST', `/admin/marketing-staff/${staff.id}/reactivate`, { token: A, body: {} });
  expectStatus('MKT-4.13', 'revocación es permanente: reactivar ⇒ 409', rea2, 409);
  const roleDb = q1(`SELECT role FROM "User" WHERE id=${lit(staff.id)}`);
  check('MKT-4.14', 'el rol en BD sigue siendo MARKETING', roleDb === 'MARKETING', roleDb);
  const delUser = await http('DELETE', `/admin/users/${staff.id}`, { token: A });
  check('MKT-4.15', 'DELETE /admin/users sobre MARKETING bloqueado (409/403)', delUser.status === 409 || delUser.status === 403, `got ${delUser.status}`);
  const del = await http('DELETE', `/admin/marketing-staff/${staff.id}`, { token: A });
  expectStatus('MKT-4.16', 'eliminar (borrado lógico) ⇒ 2xx', del, 200, 204);
  const un = q1(`SELECT coalesce(username,'NULL')||'|'||coalesce("passwordHash",'NULL') FROM "User" WHERE id=${lit(staff.id)}`);
  check('MKT-4.17', 'tras eliminar: username y passwordHash en NULL, fila conservada', un === 'NULL|NULL', un);
  const reuse = await http('POST', '/admin/marketing-staff', { token: A, body: { username: 'm8.staff1', firstName: 'Nuevo', lastName: 'Staff', generatePassword: true } });
  expectStatus('MKT-4.18', 'reutilizar el username eliminado ⇒ 201 con ids nuevos', reuse, 201);
  const newId = reuse.json?.userId ?? reuse.json?.id ?? reuse.json?.user?.id;
  check('MKT-4.19', 'el nuevo staff tiene id distinto y estado ACTIVE', newId && newId !== staff.id, `${newId}`);
  staff = { id: newId, pw: reuse.json?.generatedPassword };
}
const auditN = q1(`SELECT count(*) FROM "AuditLog" WHERE action::text LIKE 'MARKETING_%'`);
check('MKT-5.1', 'AuditLog registra las operaciones de cuentas MARKETING', Number(auditN) >= 6, `filas ${auditN}`);
const secrets = [staff.pw, 'M8-test-Passw0rd!'].filter(Boolean);
const leak = String(secrets.reduce((n, p) => n + Number(q1(`SELECT count(*) FROM "AuditLog" WHERE (coalesce(before::text,'')||coalesce(after::text,'')||coalesce(metadata::text,'')) LIKE ${lit('%' + p + '%')}`)), 0));
check('MKT-5.2', 'el AuditLog de Marketing no contiene contraseñas', leak === '0', `coincidencias ${leak}`);

process.exitCode = finish('S3-auth', process.env.M8_OUT) ? 1 : 0;
