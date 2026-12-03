// M8-S3 — H-24 por HTTP: eliminación de usuarios con consentimiento ACCOUNT_SESSION (libro, evidencias, terceros y tenants).
import { http, login, check, expectStatus, finish, q1, sql, lit } from './lib.mjs';

const tag = Date.now().toString(36);
const T = 'tenant-demo';
const adminA = (await login('admin.a@m8-test.invalid')).token;
const adminB = (await login('admin.b@m8-test.invalid')).token;
await http('POST', '/admin/consent/text-versions', { token: adminA, body: { text: `Texto vigente M8 ${tag}` } });
const textId = (await http('GET', '/public/consent/text')).json?.email?.id ?? q1(`SELECT id FROM "ConsentTextVersion" WHERE "tenantId"=${lit(T)} ORDER BY version DESC LIMIT 1`);

async function newUser(label, tenantId = T, via = 'api') {
  const email = `del.${label}.${tag}@m8-test.invalid`;
  if (via === 'api') {
    const r = await http('POST', '/auth/register', { body: { email, password: 'Reg-Passw0rd!', firstName: 'Del', lastName: label, profileType: 'USER', phone: `+54911${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, dateOfBirth: '1990-05-10', city: 'Rosario' } });
    if (r.status !== 201) throw new Error('registro ' + r.status + JSON.stringify(r.json).slice(0, 100));
    sql(`UPDATE "User" SET "emailVerified"=now() WHERE email=${lit(email)}`);
  } else {
    sql(`INSERT INTO "User"(id,"tenantId","firstName","lastName",role,status,email,"emailVerified","updatedAt") VALUES (${lit('m8del_' + label + tag)},${lit(tenantId)},'Del',${lit(label)},'USER','ACTIVE',${lit(email)},now(),now())`);
  }
  const lg = await login(email, 'Reg-Passw0rd!');
  return { email, token: lg.token, id: lg.user?.id ?? q1(`SELECT id FROM "User" WHERE email=${lit(email)}`) };
}
async function grant(u) {
  await http('GET', '/me/profile-completion', { token: u.token }); // vínculo perezoso del contacto
  const r = await http('PUT', '/me/consent/email', { token: u.token, body: { action: 'GRANT', textVersionId: textId } });
  return r;
}
const X = await newUser('x'); const Y = await newUser('y'); const Z = await newUser('z');
const gx = await grant(X), gy = await grant(Y), gz = await grant(Z);
check('DEL-0', 'tres usuarios del tenant A otorgan consentimiento por sesión de cuenta (ACCOUNT_SESSION)', [gx, gy, gz].every((g) => g.status < 300), `${gx.status}/${gy.status}/${gz.status} ${JSON.stringify(gx.json).slice(0, 100)}`);
const ev = (uid) => sql(`SELECT count(*) FROM "CommercialConsentEvent" WHERE "userId"=${lit(uid)} AND "subjectProof"='ACCOUNT_SESSION'`);
check('DEL-0b', 'cada uno tiene su GRANTED ACCOUNT_SESSION en el libro', ev(X.id) === '1' && ev(Y.id) === '1' && ev(Z.id) === '1', `${ev(X.id)}/${ev(Y.id)}/${ev(Z.id)}`);
const contactX = q1(`SELECT id FROM "Contact" WHERE "linkedUserId"=${lit(X.id)}`);
check('DEL-0c', 'el contacto de X está vinculado a su cuenta', Boolean(contactX));

// huellas de las filas ajenas (Y, Z, otros tenants) y del contenido inmutable del evento de X (sin las columnas que se anonimizan)
const xEvId = q1(`SELECT id FROM "CommercialConsentEvent" WHERE "userId"=${lit(X.id)}`);
const fpOthers = () => sql(`SELECT md5(string_agg(e::text, '|' ORDER BY e.id)) FROM "CommercialConsentEvent" e WHERE e.id <> ${lit(xEvId)}`);
const fpOthers0 = fpOthers();
const xEvent0 = sql(`SELECT id||'|'||"tenantId"||'|'||"contactId"||'|'||"identityId"||'|'||action::text||'|'||"actorType"::text||'|'||"subjectProof"||'|'||"sourceChannel"||'|'||"textVersionId"||'|'||"requestKey"||'|'||"payloadHash"||'|'||"streamSeq" FROM "CommercialConsentEvent" WHERE "userId"=${lit(X.id)}`);
const totalEvents0 = Number(q1(`SELECT count(*) FROM "CommercialConsentEvent"`));
const otherUsers0 = q1(`SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM "User" u WHERE u.id <> ${lit(X.id)}`);
const otherContacts0 = q1(`SELECT md5(string_agg(c::text, '|' ORDER BY c.id)) FROM "Contact" c WHERE c.id <> ${lit(contactX)}`);

const pf = await http('GET', `/admin/users/${X.id}/delete-preflight`, { token: adminA });
check('DEL-1', 'preflight de eliminación permite borrar a un usuario con consentimiento', pf.status === 200 && pf.json?.canDelete !== false, `status ${pf.status} ${JSON.stringify(pf.json?.blockers ?? '').slice(0, 100)}`);
const crossTenant = await http('DELETE', `/admin/users/${X.id}`, { token: adminB });
check('DEL-2', 'ADMIN de otro tenant no puede borrarlo (404)', crossTenant.status === 404, `status ${crossTenant.status}`);
const noAuth = await http('DELETE', `/admin/users/${X.id}`, {});
check('DEL-3', 'sin sesión ⇒ 401', noAuth.status === 401);
const asUser = await http('DELETE', `/admin/users/${X.id}`, { token: Y.token });
check('DEL-4', 'un USER no puede borrar a otro (403)', asUser.status === 403, `status ${asUser.status}`);
const del = await http('DELETE', `/admin/users/${X.id}`, { token: adminA });
expectStatus('DEL-5', 'ADMIN elimina al usuario con consentimiento ⇒ 2xx (antes de H-24: 500)', del, 200, 204);
check('DEL-6', 'el usuario ya no existe', q1(`SELECT count(*) FROM "User" WHERE id=${lit(X.id)}`) === '0');
const anon = sql(`SELECT ("anonymizedAt" IS NOT NULL)::text||'|'||coalesce("userId",'NULL')||'|'||coalesce("actorUserId",'NULL') FROM "CommercialConsentEvent" WHERE id=(SELECT split_part(${lit(xEvent0)},'|',1))`);
check('DEL-7', 'el evento histórico de X se conserva anonimizado (anonymizedAt, userId y actorUserId a NULL)', anon === 'true|NULL|NULL', anon);
const xEvent1 = sql(`SELECT id||'|'||"tenantId"||'|'||"contactId"||'|'||"identityId"||'|'||action::text||'|'||"actorType"::text||'|'||"subjectProof"||'|'||"sourceChannel"||'|'||"textVersionId"||'|'||"requestKey"||'|'||"payloadHash"||'|'||"streamSeq" FROM "CommercialConsentEvent" WHERE id=(SELECT split_part(${lit(xEvent0)},'|',1))`);
check('DEL-8', 'el resto del contenido del evento (acción, prueba, texto, hashes, orden) no cambia', xEvent1 === xEvent0, '');
check('DEL-9', 'el libro conserva todas sus filas (ninguna se borra)', Number(q1(`SELECT count(*) FROM "CommercialConsentEvent"`)) === totalEvents0, '');
check('DEL-10', 'eventos de otros usuarios y tenants, intactos (huella idéntica)', fpOthers() === fpOthers0, '');
check('DEL-11', 'ningún otro usuario fue modificado', q1(`SELECT md5(string_agg(u::text, '|' ORDER BY u.id)) FROM "User" u WHERE u.id <> ${lit(X.id)}`) === otherUsers0, '');
const cX = sql(`SELECT coalesce("linkedUserId",'NULL')||'|'||("linkMethod" IS NOT NULL)::text||'|'||("deletedAt" IS NULL)::text FROM "Contact" WHERE id=${lit(contactX)}`);
check('DEL-12', 'el contacto de X se conserva, sin vínculo (el historial comercial no se pierde) y sin alterar otros contactos', cX === 'NULL|true|true' && q1(`SELECT md5(string_agg(c::text, '|' ORDER BY c.id)) FROM "Contact" c WHERE c.id <> ${lit(contactX)}`) === otherContacts0, cX);
const aud = sql(`SELECT action::text FROM "AuditLog" WHERE "entityId"=${lit(X.id)} AND action::text LIKE 'ADMIN_USER_DELET%'`);
check('DEL-13', 'la eliminación queda auditada (ADMIN_USER_DELETED)', /ADMIN_USER_DELETED/.test(aud), aud);
const stillY = await http('GET', '/me/consent', { token: Y.token });
check('DEL-14', 'el usuario ajeno (Y) conserva sesión y consentimiento', stillY.status === 200 && ev(Y.id) === '1', `status ${stillY.status}`);
const elig = (await http('GET', `/marketing/contacts/${contactX}`, { token: (await login('m8.crm', 'M8-Staff-Passw0rd!')).token })).json?.channels?.email;
check('DEL-15', 'la elegibilidad del contacto huérfano no conserva consentimiento de una cuenta inexistente', elig?.eligible === false, JSON.stringify(elig ?? '').slice(0, 160));

// borrado profundo (admin/deep-delete) de otro usuario con consentimiento
const pf2 = await http('GET', `/admin/deep-delete/user/${Z.id}/preflight`, { token: adminA });
const dd = await http('DELETE', `/admin/deep-delete/user/${Z.id}`, { token: adminA, body: { confirm: true } });
check('DEL-16', 'borrado profundo de un usuario con consentimiento ⇒ 2xx o rechazo controlado (nunca 5xx)', dd.status < 500, `preflight ${pf2.status}, delete ${dd.status} ${JSON.stringify(dd.json).slice(0, 140)}`);
if (dd.status < 300) {
  const zLeft = q1(`SELECT count(*) FROM "User" WHERE id=${lit(Z.id)} AND "deletedAt" IS NULL`);
  check('DEL-17', 'tras el borrado profundo, el usuario ya no está activo y su evento sigue en el libro', zLeft === '0' && Number(q1(`SELECT count(*) FROM "CommercialConsentEvent"`)) === totalEvents0, `activos ${zLeft}`);
}
// usuario sin consentimiento y usuario de otro tenant
const W = await newUser('w');
const dw = await http('DELETE', `/admin/users/${W.id}`, { token: adminA });
check('DEL-18', 'regresión: usuario sin consentimiento se elimina como antes', dw.status < 300, `status ${dw.status}`);
sql(`INSERT INTO "User"(id,"tenantId","firstName","lastName",role,status,email,"emailVerified","updatedAt") VALUES (${lit('m8delB' + tag)},'m8-tenant-b','Del','B','USER','ACTIVE',${lit('delb.' + tag + '@m8-test.invalid')},now(),now())`);
const crossDel = await http('DELETE', `/admin/users/${'m8delB' + tag}`, { token: adminA });
check('DEL-19', 'ADMIN A no puede borrar un usuario del tenant B (404) y éste sigue existiendo', crossDel.status === 404 && q1(`SELECT count(*) FROM "User" WHERE id=${lit('m8delB' + tag)}`) === '1', `status ${crossDel.status}`);

process.exitCode = finish('S3-delete', process.env.M8_OUT) ? 1 : 0;
