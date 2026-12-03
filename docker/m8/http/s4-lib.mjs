// M8-S4 — utilidades: siembra directa (SQL) de contactos externos con consentimiento vigente para pruebas de campañas y rendimiento.
import { sql, lit, q1 } from './lib.mjs';

const T = 'tenant-demo';
export function latestTextId(tenant = T) {
  return q1(`SELECT id FROM "ConsentTextVersion" WHERE "tenantId"=${lit(tenant)} AND channel='EMAIL' ORDER BY version DESC LIMIT 1`);
}

/** Crea contactos externos consentidos. specs: [{ prefix, n }] → emails `${prefix}${tag}-${i}@m8-test.invalid`, nombre `S4RUN ${tag} …`. */
export function seedConsentedExternals(tag, specs, { tenant = T, batch = 500 } = {}) {
  const textId = latestTextId(tenant);
  if (!textId) throw new Error('No hay versión de texto de consentimiento (publicar una antes)');
  const rows = [];
  for (const { prefix, n } of specs) for (let i = 0; i < n; i++) rows.push({ k: `${prefix}${tag}-${i}`, email: `${prefix}${tag}-${i}@m8-test.invalid`.toLowerCase() });
  let created = 0;
  for (let b = 0; b < rows.length; b += batch) {
    const part = rows.slice(b, b + batch);
    const c = part.map((r) => `(${lit('s4c_' + r.k)},${lit(tenant)},${lit('S4RUN ' + tag + ' ' + r.k)},'CAPTURED','1990-01-01','SUBJECT_DECLARED',now())`).join(',');
    const i = part.map((r) => `(${lit('s4i_' + r.k)},${lit(tenant)},${lit('s4c_' + r.k)},'EMAIL',${lit(r.email)},${lit(r.email)},'EMAIL',true,now())`).join(',');
    const x = part.map((r) => `(${lit('s4x_' + r.k)},${lit(tenant)},${lit('s4c_' + r.k)},'MARKETING_MANUAL_CAPTURE','MARKETING_MANUAL','CREATED',${lit('s4req-' + r.k)},'IN_PERSON')`).join(',');
    const e = part.map((r) => `(${lit('s4e_' + r.k)},${lit(tenant)},${lit('s4c_' + r.k)},${lit('s4i_' + r.k)},'EMAIL','EMAIL','COMMERCIAL_PROMOTIONS','GRANTED','SUBJECT','DOUBLE_OPT_IN','DOI_CONFIRM',${lit(textId)},${lit('s4ev-' + r.k)},${lit('c'.repeat(64))},1)`).join(',');
    sql(`BEGIN;
INSERT INTO "Contact"(id,"tenantId","fullName","fullNameTrust","birthDate","birthDateTrust","updatedAt") VALUES ${c};
INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","primaryKey","isPrimary","updatedAt") VALUES ${i};
INSERT INTO "ContactInteraction"(id,"tenantId","contactId",kind,"sourceChannel",outcome,"requestKey","declaredSource") VALUES ${x};
INSERT INTO "CommercialConsentEvent"(id,"tenantId","contactId","identityId","identityType",channel,purpose,action,"actorType","subjectProof","sourceChannel",${'"textVersionId"'},"requestKey","payloadHash","streamSeq") VALUES ${e.replace(/'EMAIL','EMAIL','COMMERCIAL_PROMOTIONS'/g, "'EMAIL','EMAIL','COMMERCIAL_PROMOTIONS'")};
COMMIT;`);
    created += part.length;
  }
  return created;
}
