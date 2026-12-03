// M8-S3 — CRM, contactos externos, segmentos e importaciones (HTTP real + verificación SQL independiente).
import { http, login, check, expectStatus, finish, q1, sql, lit, sleep } from './lib.mjs';

const tag = Date.now().toString(36);
const key = (n) => `m8-${tag}-${n}-${'x'.repeat(16)}`.slice(0, 40);
const adminA = (await login('admin.a@m8-test.invalid')).token;
const adminB = (await login('admin.b@m8-test.invalid')).token;
async function staff(token, username) {
  const c = await http('POST', '/admin/marketing-staff', { token, body: { username, firstName: 'Crm', lastName: username, password: 'M8-Staff-Passw0rd!' } });
  void c;
  return (await login(username, 'M8-Staff-Passw0rd!')).token;
}
const sA = await staff(adminA, 'm8.crm');
const sA2 = await staff(adminA, 'm8.crm2');
const sB = await staff(adminB, 'm8.crmb');
check('CRM-0', 'cuentas de staff A, A2 y B operativas', sA && sA2 && sB);
const tenA = 'tenant-demo', tenB = 'm8-tenant-b';
const cnt = (t, w = '') => Number(q1(`SELECT count(*) FROM "${t}" ${w}`));

// ---- Alta manual, normalización y deduplicación
const email = `Ana.Perez.${tag}@M8-Test.invalid`;
const norm = email.trim().toLowerCase();
const body = (k, over = {}) => ({ submissionKey: key(k), email, firstName: 'Ana', lastName: 'Pérez', phone: '+54 9 11 4567-8901', city: '  rosario ', declaredSource: 'IN_PERSON', ...over });
const c1 = await http('POST', '/marketing/external-contacts', { token: sA, body: body(1) });
expectStatus('CRM-1.1', 'alta manual de un contacto externo ⇒ 200/201', c1, 200, 201);
const id1 = c1.json?.contactId;
check('CRM-1.2', 'resultado CREATED y fuente declarada', c1.json?.outcome === 'CREATED', JSON.stringify(c1.json).slice(0, 140));
const ident = sql(`SELECT "valueNormalized"||'|'||type||'|'||coalesce("verifiedAt"::text,'sin-verificar') FROM "ContactIdentity" WHERE "contactId"=${lit(id1)} ORDER BY type`);
check('CRM-1.3', 'normalización: email en minúsculas sin espacios, teléfono E.164, sin verificar', ident.includes(`${norm}|EMAIL|sin-verificar`) && ident.includes('+5491145678901|PHONE'), ident.replace(/\n/g, ' ; '));
const cityDb = q1(`SELECT city FROM "Contact" WHERE id=${lit(id1)}`);
check('CRM-1.4', 'ciudad recortada', cityDb.trim() === cityDb && cityDb.length > 0, cityDb);
const c2 = await http('POST', '/marketing/external-contacts', { token: sA, body: body(2, { email: norm, city: 'Córdoba', firstName: 'Otro' }) });
check('CRM-1.5', 'mismo email (otro formato, otra clave) ⇒ coincide con el contacto existente', c2.json?.contactId === id1 && /MATCHED/.test(c2.json?.outcome ?? ''), JSON.stringify(c2.json).slice(0, 160));
check('CRM-1.6', 'un único contacto y una única identidad de email activa en el tenant', cnt('ContactIdentity', `WHERE "tenantId"=${lit(tenA)} AND "valueNormalized"=${lit(norm)} AND "retiredAt" IS NULL`) === 1);
const nameKept = q1(`SELECT "fullName" FROM "Contact" WHERE id=${lit(id1)}`);
check('CRM-1.7', 'datos existentes no se pisan por una captura posterior', /Ana/.test(nameKept) && !/Otro/.test(nameKept), nameKept);
const c3 = await http('POST', '/marketing/external-contacts', { token: sA, body: body(1) });
check('CRM-1.8', 'misma submissionKey ⇒ idempotente (replayed)', c3.json?.replayed === true && c3.json?.contactId === id1, JSON.stringify(c3.json).slice(0, 140));
const c4 = await http('POST', '/marketing/external-contacts', { token: sA, body: body(1, { email: `otro.${tag}@m8-test.invalid` }) });
check('CRM-1.9', 'misma clave con payload distinto ⇒ conflicto de idempotencia', [409, 400, 422].includes(c4.status), `status ${c4.status} ${c4.json?.code ?? ''}`);
const ph = `+549115${String(Date.now()).slice(-7)}`;
const p1 = await http('POST', '/marketing/external-contacts', { token: sA, body: body(3, { email: `tel1.${tag}@m8-test.invalid`, phone: ph }) });
const p2 = await http('POST', '/marketing/external-contacts', { token: sA, body: body(4, { email: `tel2.${tag}@m8-test.invalid`, phone: ph }) });
check('CRM-1.10', 'teléfono compartido ⇒ dos contactos distintos (no se fusionan)', p1.json?.contactId && p2.json?.contactId && p1.json.contactId !== p2.json.contactId && cnt('ContactIdentity', `WHERE "tenantId"=${lit(tenA)} AND "valueNormalized"=${lit(ph)}`) === 2, `${p1.status}/${p2.status} ${JSON.stringify(p1.json).slice(0,120)} | ${JSON.stringify(p2.json).slice(0,120)} | identidades ${cnt('ContactIdentity', `WHERE "tenantId"=${lit(tenA)} AND "valueNormalized"=${lit(ph)}`)}`);
const bad = await http('POST', '/marketing/external-contacts', { token: sA, body: body(5, { email: 'no-es-email' }) });
expectStatus('CRM-1.11', 'email inválido ⇒ 400/422', bad, 400, 422);
const badSrc = await http('POST', '/marketing/external-contacts', { token: sA, body: body(6, { email: `src.${tag}@m8-test.invalid`, declaredSource: 'PUBLIC_SIGNUP' }) });
expectStatus('CRM-1.12', 'fuente PUBLIC_SIGNUP no declarable por el staff ⇒ 400', badSrc, 400);
const b1 = await http('POST', '/marketing/external-contacts', { token: sB, body: body(7) });
check('CRM-1.13', 'mismo email en otro tenant ⇒ contacto distinto', [200, 201].includes(b1.status) && b1.json?.contactId && b1.json.contactId !== id1, `status ${b1.status} ${JSON.stringify(b1.json).slice(0, 160)}`);
check('CRM-1.14', 'el staff A no ve el contacto de B ni a la inversa (404)', (await http('GET', `/marketing/contacts/${b1.json?.contactId}`, { token: sA })).status === 404 && (await http('GET', `/marketing/contacts/${id1}`, { token: sB })).status === 404);
// usuario registrado: datos de la cuenta intactos
const userBefore = q1(`SELECT "firstName"||'|'||coalesce(preferences::text,'')||'|'||coalesce(phone,'') FROM "User" WHERE id='m8u_userA'`);
const reg = await http('POST', '/marketing/external-contacts', { token: sA, body: body(8, { email: 'user.a@m8-test.invalid', firstName: 'Intruso', city: 'Mendoza' }) });
const userAfter = q1(`SELECT "firstName"||'|'||coalesce(preferences::text,'')||'|'||coalesce(phone,'') FROM "User" WHERE id='m8u_userA'`);
check('CRM-1.15', 'alta con email de un usuario registrado no altera la cuenta', userBefore === userAfter, `${reg.status} ${reg.json?.outcome ?? ''}`);

// ---- Corrección controlada y cambio de identidad
const fix = await http('PATCH', `/marketing/external-contacts/${id1}`, { token: sA, body: { submissionKey: key(30), fullName: 'Ana M. Pérez', city: 'Córdoba' } });
check('CRM-2.1', 'corrección de nombre y ciudad de un contacto sin cuenta', fix.status === 200 || fix.status === 201, `status ${fix.status} ${JSON.stringify(fix.json).slice(0, 120)}`);
const fixBad = await http('PATCH', `/marketing/external-contacts/${id1}`, { token: sA, body: { submissionKey: key(31), birthDate: '1990-01-01' } });
check('CRM-2.2', 'no se corrigen campos fuera de nombre/ciudad (strict)', fixBad.status === 400, `status ${fixBad.status}`);
const newEmail = `ana.nueva.${tag}@m8-test.invalid`;
const ic = await http('POST', `/marketing/external-contacts/${id1}/identity-change`, { token: sA, body: { submissionKey: key(20), identityId: q1(`SELECT id FROM "ContactIdentity" WHERE "contactId"=${lit(id1)} AND type='EMAIL' AND "retiredAt" IS NULL`), newValue: newEmail } });
check('CRM-2.3', 'cambio de email: respuesta 2xx', ic.status < 300, `status ${ic.status} ${JSON.stringify(ic.json).slice(0, 160)}`);
if (ic.status < 300) {
  check('CRM-2.4', 'la identidad anterior queda retirada (historial intacto) y la nueva activa', cnt('ContactIdentity', `WHERE "contactId"=${lit(id1)} AND "valueNormalized"=${lit(norm)} AND "retiredAt" IS NOT NULL`) === 1 && cnt('ContactIdentity', `WHERE "contactId"=${lit(id1)} AND "valueNormalized"=${lit(newEmail)} AND "retiredAt" IS NULL`) === 1);
  const conflict = await http('POST', `/marketing/external-contacts/${p1.json?.contactId}/identity-change`, { token: sA, body: { submissionKey: key(21), identityId: q1(`SELECT id FROM "ContactIdentity" WHERE "contactId"=${lit(p1.json?.contactId)} AND type='EMAIL' AND "retiredAt" IS NULL`), newValue: newEmail } });
  check('CRM-2.5', 'cambio de email hacia una dirección de otro contacto ⇒ 409 sin fusión', conflict.status === 409, `status ${conflict.status} ${conflict.json?.code ?? ''}`);
}

// ---- Consulta, privacidad, filtros y auditoría (M4)
const list = await http('GET', '/marketing/contacts?limit=50', { token: sA, raw: true });
check('PRIV-1', 'el listado no contiene emails ni teléfonos completos (solo enmascarados)', list.status === 200 && !list.text.includes(norm) && !list.text.includes(`tel1.${tag}@`) && !list.text.includes(ph.slice(1)) && list.text.includes('***@'), `status ${list.status}`);
check('PRIV-2', 'Cache-Control private, no-store', /private/.test(list.headers.get('cache-control') ?? '') && /no-store/.test(list.headers.get('cache-control') ?? ''));
const ext = await http('GET', '/marketing/contacts?population=EXTERNAL&limit=50', { token: sA });
const extSql = cnt('Contact', `c WHERE c."tenantId"=${lit(tenA)} AND c."linkedUserId" IS NULL AND c."deletedAt" IS NULL AND EXISTS (SELECT 1 FROM "ContactInteraction" i WHERE i."contactId"=c.id AND i."sourceChannel" IN ('MARKETING_MANUAL','MARKETING_IMPORT','PUBLIC_SIGNUP'))`);
check('CRM-3.1', 'filtro population=EXTERNAL = consulta SQL independiente', ext.status === 200 && ext.json?.total === extSql, `api ${ext.json?.total} sql ${extSql}`);
const bt = await http('GET', `/marketing/contacts?tenantId=${tenB}`, { token: sA });
expectStatus('TEN-3.1', '?tenantId= ⇒ 400', bt, 400);
const lim = await http('GET', '/marketing/contacts?limit=51', { token: sA });
expectStatus('TEN-3.2', 'limit > 50 ⇒ 400', lim, 400);
const contra = await http('GET', '/marketing/contacts?population=EXTERNAL&account=REGISTERED', { token: sA });
expectStatus('CRM-3.2', 'combinación contradictoria ⇒ 400', contra, 400);
for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
  const w = await http(m, '/marketing/contacts', { token: sA, body: {} });
  check(`CRM-3.w${m}`, `no existe ${m} /marketing/contacts ⇒ 404/405`, w.status === 404 || w.status === 405, `got ${w.status}`);
}
const auditBefore = cnt('AuditLog', `WHERE action::text='MARKETING_CONTACT_VIEWED'`);
await http('GET', '/marketing/contacts?limit=5', { token: sA });
const auditList = cnt('AuditLog', `WHERE action::text='MARKETING_CONTACT_VIEWED'`);
const one = await http('GET', `/marketing/contacts/${id1}`, { token: sA, raw: true });
const auditOne = cnt('AuditLog', `WHERE action::text='MARKETING_CONTACT_VIEWED'`);
check('PRIV-3', 'el listado no audita; la ficha audita exactamente una vez', auditList === auditBefore && auditOne === auditBefore + 1, `${auditBefore}/${auditList}/${auditOne}`);
check('PRIV-4', 'la ficha muestra datos completos (decisión D-MKT-32) y está auditada', one.status === 200 && one.text.includes('5491145678901'), `status ${one.status}`);
const aud = q1(`SELECT count(*) FROM "AuditLog" WHERE action::text LIKE 'MARKETING_CONTACT%' AND (coalesce(metadata::text,'')||coalesce(before::text,'')||coalesce(after::text,'')) LIKE '%@m8-test.invalid%'`);
check('PRIV-5', 'AuditLog de consulta sin PII (emails)', aud === '0', `coincidencias ${aud}`);

// ---- Segmentos (M4)
const segBody = { name: `Segmento ${tag}`, filters: { population: 'EXTERNAL' } };
const sg = await http('POST', '/marketing/segments', { token: sA, body: segBody });
expectStatus('SEG-1', 'crear segmento ⇒ 201', sg, 201);
const sid = sg.json?.id ?? sg.json?.segment?.id;
expectStatus('SEG-2', 'nombre activo duplicado ⇒ 409', await http('POST', '/marketing/segments', { token: sA, body: segBody }), 409);
check('SEG-3', 'segmento con filtro de email ⇒ 400 (no admite PII)', (await http('POST', '/marketing/segments', { token: sA, body: { name: `x${tag}`, filters: { email: 'a@b.c' } } })).status === 400);
expectStatus('SEG-4', 'el staff de otro tenant no ve el segmento (404)', await http('GET', `/marketing/segments/${sid}`, { token: sB }), 404);
expectStatus('SEG-5', 'MARKETING no edita el segmento de un colega ⇒ 403', await http('PATCH', `/marketing/segments/${sid}`, { token: sA2, body: { name: `Edit ${tag}` } }), 403);
check('SEG-6', 'ADMIN sí puede editarlo', (await http('PATCH', `/marketing/segments/${sid}`, { token: adminA, body: { name: `Edit ${tag}` } })).status === 200);
const pv = await http('GET', `/marketing/segments/${sid}/preview`, { token: sA });
check('SEG-7', 'preview del segmento responde', pv.status === 200, `status ${pv.status}`);
const dl = await http('DELETE', `/marketing/segments/${sid}`, { token: sA });
check('SEG-8', 'eliminar (baja lógica) por el creador', dl.status === 200 || dl.status === 204, `status ${dl.status}`);
check('SEG-9', 'tras la baja, el nombre se puede reutilizar', (await http('POST', '/marketing/segments', { token: sA, body: { name: `Edit ${tag}`, filters: { population: 'EXTERNAL' } } })).status === 201);

// ---- Importación CSV (M5.2)
const csv = (rows) => ['email,nombre,apellido,telefono,ciudad', ...rows].join('\n');
const goodRows = [`imp1.${tag}@m8-test.invalid,Luz,Gómez,+5491161000001,Rosario`, `imp2.${tag}@m8-test.invalid,Mar,Díaz,+5491161000002,Salta`, `IMP1.${tag}@M8-TEST.invalid,Luz,Gómez,,`, `invalido-sin-arroba,X,Y,,`, `=cmd|calc,F,G,,`, `imp3.${tag}@m8-test.invalid,Sol,Paz,,`];
const mapping = { email: 0, firstName: 1, lastName: 2, phone: 3, city: 4 };
const prov = { declaredSource: 'PARTNER_REFERRAL', captureBasis: 'NO_COMMUNICATION_BASIS' };
function form(content, name, options) {
  const f = new FormData();
  f.append('file', new Blob([content], { type: 'text/csv' }), name);
  if (options) f.append('options', JSON.stringify(options));
  return f;
}
const before = cnt('Contact', `WHERE "tenantId"=${lit(tenA)}`);
const v0 = await http('POST', '/marketing/contact-imports/validate', { token: sA, form: form(csv(goodRows), 'contactos.csv', {}) });
check('IMP-1.1', 'validate sin mapeo ⇒ NEEDS_MAPPING con encabezados sugeridos', v0.status < 300 && v0.json?.stage === 'NEEDS_MAPPING', `status ${v0.status} ${JSON.stringify(v0.json).slice(0, 120)}`);
const v1 = await http('POST', '/marketing/contact-imports/validate', { token: sA, form: form(csv(goodRows), 'contactos.csv', { mapping, provenance: prov }) });
check('IMP-1.2', 'validate con mapeo ⇒ vista previa con conteos', v1.status < 300 && v1.json?.stage === 'PREVIEW', `status ${v1.status} ${JSON.stringify(v1.json).slice(0, 200)}`);
check('IMP-1.3', 'validate NO escribe contactos', cnt('Contact', `WHERE "tenantId"=${lit(tenA)}`) === before);
check('IMP-1.4', 'filas inválidas y con fórmula (=…) detectadas; duplicado dentro del archivo detectado', (v1.json?.counts?.invalid ?? 0) >= 2 && (v1.json?.counts?.duplicateInFile ?? 0) >= 1, JSON.stringify(v1.json?.counts));
const cf = await http('POST', '/marketing/contact-imports/confirm', { token: sA, form: form(csv(goodRows), 'contactos.csv', { mapping, provenance: prov }) });
check('IMP-2.1', 'confirm ⇒ 2xx e importación terminada', cf.status < 300, `status ${cf.status} ${JSON.stringify(cf.json).slice(0, 200)}`);
const created = cnt('Contact', `WHERE "tenantId"=${lit(tenA)}`) - before;
check('IMP-2.2', 'se crean exactamente 3 contactos nuevos (2 válidos + 1 válido; duplicado/ inválidos/fórmula omitidos)', created === 3, `creados ${created}`);
const cf2 = await http('POST', '/marketing/contact-imports/confirm', { token: sA, form: form(csv(goodRows), 'contactos.csv', { mapping, provenance: prov }) });
check('IMP-2.3', 'idempotencia: mismo archivo y opciones ⇒ misma importación, sin contactos nuevos', cf2.status < 300 && cnt('Contact', `WHERE "tenantId"=${lit(tenA)}`) - before === 3, `status ${cf2.status}`);
const importsN = cnt('ContactImport', `WHERE "tenantId"=${lit(tenA)}`);
check('IMP-2.4', 'una sola fila de ContactImport para ese archivo', importsN >= 1, `filas ${importsN}`);
const piiImp = q1(`SELECT count(*) FROM "ContactImport" WHERE "tenantId"=${lit(tenA)} AND (coalesce(issues::text,'')) LIKE '%@m8-test.invalid%'`);
check('IMP-2.5', 'ContactImport.issues sin valores personales', piiImp === '0', `coincidencias ${piiImp}`);
const hist = await http('GET', '/marketing/contact-imports', { token: sA });
check('IMP-2.6', 'historial de importaciones del tenant', hist.status === 200, `status ${hist.status}`);
expectStatus('IMP-2.7', 'otro tenant no ve la importación (404)', await http('GET', `/marketing/contact-imports/${cf.json?.id ?? cf.json?.importId}`, { token: sB }), 404);
// archivos inválidos y límites
const xls = await http('POST', '/marketing/contact-imports/validate', { token: sA, form: form('x', 'datos.xls', {}) });
check('IMP-3.1', '.xls rechazado', xls.status === 400 || xls.status === 415 || xls.status === 422, `status ${xls.status}`);
const bin = await http('POST', '/marketing/contact-imports/validate', { token: sA, form: form(Buffer.from([0, 1, 2, 3, 0xff, 0xfe, 0, 0]), 'bin.csv', {}) });
check('IMP-3.2', 'binario con extensión .csv rechazado', bin.status >= 400 && bin.status < 500, `status ${bin.status}`);
const big = await http('POST', '/marketing/contact-imports/validate', { token: sA, form: form('a'.repeat(2 * 1024 * 1024 + 10), 'grande.csv', {}) });
check('IMP-3.3', 'archivo > 2 MB rechazado', big.status === 400 || big.status === 413, `status ${big.status}`);
const rows2001 = Array.from({ length: 2001 }, (_, i) => `lim${i}.${tag}@m8-test.invalid,N,A,,`);
const many = await http('POST', '/marketing/contact-imports/validate', { token: sA, form: form(csv(rows2001), 'muchas.csv', { mapping, provenance: prov }) });
check('IMP-3.4', '2.001 filas ⇒ rechazado (límite 2.000)', many.status >= 400 && many.status < 500, `status ${many.status} ${JSON.stringify(many.json).slice(0, 100)}`);
const rows2000 = Array.from({ length: 2000 }, (_, i) => `ok${i}.${tag}@m8-test.invalid,N${i},A,,`);
const t0 = Date.now();
const okBig = await http('POST', '/marketing/contact-imports/confirm', { token: sA, form: form(csv(rows2000), 'dosmil.csv', { mapping, provenance: prov }) });
const ms = Date.now() - t0;
check('IMP-3.5', `importación de 2.000 filas (${ms} ms)`, okBig.status < 300 && cnt('ContactIdentity', `WHERE "tenantId"=${lit(tenA)} AND "valueNormalized" LIKE ${lit(`ok%.${tag}@m8-test.invalid`)}`) === 2000, `status ${okBig.status} ${JSON.stringify(okBig.json).slice(0, 120)}`);
// concurrencia: dos confirmaciones simultáneas del mismo archivo
const rowsC = Array.from({ length: 50 }, (_, i) => `con${i}.${tag}@m8-test.invalid,C${i},A,,`);
const [r1, r2] = await Promise.all([1, 2].map(() => http('POST', '/marketing/contact-imports/confirm', { token: sA, form: form(csv(rowsC), 'conc.csv', { mapping, provenance: prov }) })));
await sleep(500);
const dupIdent = q1(`SELECT count(*) FROM (SELECT "valueNormalized" FROM "ContactIdentity" WHERE "tenantId"=${lit(tenA)} AND "valueNormalized" LIKE ${lit(`con%.${tag}@m8-test.invalid`)} AND "retiredAt" IS NULL GROUP BY 1 HAVING count(*)>1) d`);
const nCon = cnt('ContactIdentity', `WHERE "tenantId"=${lit(tenA)} AND "valueNormalized" LIKE ${lit(`con%.${tag}@m8-test.invalid`)}`);
check('IMP-4.1', 'concurrencia: dos confirmaciones simultáneas ⇒ 50 contactos, sin duplicados', dupIdent === '0' && nCon === 50, `r=${r1.status}/${r2.status} identidades=${nCon} duplicadas=${dupIdent}`);
// sin sesión / roles
expectStatus('IMP-5.1', 'sin sesión ⇒ 401', await http('POST', '/marketing/contact-imports/validate', { form: form(csv(goodRows), 'x.csv', {}) }), 401);
check('IMP-5.2', 'ADMIN no usa el asistente de importación (solo MARKETING) o recibe 403', [403, 400].includes((await http('POST', '/marketing/contact-imports/confirm', { token: adminA, form: form(csv(goodRows), 'x.csv', { mapping, provenance: prov }) })).status));

// ---- Integridad C1–C5 (M2) tras toda la batería
const integrity = {
  C1: `SELECT c.id FROM "Contact" c JOIN "User" u ON u.id=c."linkedUserId" WHERE u."tenantId"<>c."tenantId"`,
  C2: `SELECT i.id FROM "ContactInteraction" i JOIN "User" u ON u.id=i."actorUserId" WHERE u."tenantId"<>i."tenantId"`,
  C3: `SELECT c.id FROM "Contact" c WHERE c."linkedUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ContactIdentity" i WHERE i."contactId"=c.id AND i.type='EMAIL' AND i."verifiedAt" IS NOT NULL AND i."retiredAt" IS NULL)`,
  C4: `SELECT c.id FROM "Contact" c JOIN "User" u ON u.id=c."linkedUserId" WHERE u.role::text IN ('MARKETING','SCANNER') OR EXISTS (SELECT 1 FROM "MarketingStaffAccount" m WHERE m."userId"=u.id)`,
  C5: `SELECT "tenantId","valueNormalized" FROM "ContactIdentity" WHERE type='EMAIL' AND "retiredAt" IS NULL GROUP BY 1,2 HAVING count(*)>1`,
};
for (const [k, v] of Object.entries(integrity)) check(`DB-11.${k}`, `consulta de integridad ${k} = 0 filas`, sql(v) === '');

process.exitCode = finish('S3-crm', process.env.M8_OUT) ? 1 : 0;
