# Handoff autosuficiente — M4 (CRM y segmentación) y siguientes

Para abrir una conversación nueva sin el contexto de M3. **M4 NO se inició** y requiere aprobación expresa. Estado: M3 **cerrada en desarrollo local, QA de integración pendiente** ([`../audits/M3_CIERRE.md`](../audits/M3_CIERRE.md)). Etiquetas: **[código]** verificado en el repositorio · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**; migraciones sin aplicar: `20261202120000_marketing_role`, `…130000_marketing_staff_account`, `…140000_contact_base`, `…150000_commercial_consent_ledger`, `20261202160000_m3_consumer_onboarding`. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones. Cambios ajenos a preservar: `packages/shared/src/benefit-settlement-operations.assert.ts`, `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes.
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/decisions/DECISIONS.md` §7 (D-MKT-1…31), [`../modules/consumer-profile.md`](../modules/consumer-profile.md), [`../modules/consent.md`](../modules/consent.md), [`../modules/contacts.md`](../modules/contacts.md), [`../audits/M3_CIERRE.md`](../audits/M3_CIERRE.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe [código]
- **Registro de consumidores:** datos obligatorios, 18+ en backend, teléfono E.164, tenant del servidor, intención de consentimiento (30 días, solo EMAIL); onboarding Google con ticket; `GET /public/consent/text`.
- **Contactos:** `User` es la fuente de verdad; `Contact` se vincula y sincroniza de forma **perezosa** (`ConsumerContactSyncService`, solo con email verificado, sin backfill). **Ningún endpoint lee contactos.**
- **Consentimiento:** `ConsentService` con hooks transaccionales (`afterWrite`) y auditoría `CONSENT_*` de acciones ADMIN; `ConsumerConsentService` (confirmar intención, otorgar, revocar); `ConsentOptOutService` (baja → libro + `emailOptIn=false` + intenciones; **solo sentido de baja**); administración de textos solo ADMIN (`/admin/consent/text-versions`).
- **Perfil:** `/me/profile-completion` (+ «Ahora no» 7 días), `/me/consent*`, tarjetas web en `/me` y `/me/account`.
- **No integrado todavía (M5):** `CommercialEligibilityService` y `ContactRetentionService` (solo lectura, sin consumidores), worker, audiencias y campañas siguen usando `UserMarketingPreference`. Audiencia nueva = 0.

## 3. Decisiones cerradas que condicionan M4 (no reabrir)
D-MKT-1…24 y **D-MKT-25** (fuente de verdad en `User`, 18+, tenant del servidor), **26** (intenciones), **27** (onboarding Google), **28** (bajas en un solo sentido), **29** (textos solo ADMIN), **30** (vinculación perezosa, A → B → A, auditoría transaccional), **31** (la baja nunca falla). D-MKT-5…12: MARKETING es staff interno, excluido de contactos y campañas.

## 4. Alcance propuesto de M4 (a aprobar)
1. **Lectura de contactos para MARKETING** (hoy denegado por defecto): listados/fichas con paginación, aislamiento por tenant, sin exponer enumeración, con permisos propios; el consentimiento y la elegibilidad se **muestran** desde `CommercialEligibilityService` (solo lectura).
2. **Segmentación y exportación** con auditoría y reglas de privacidad (qué campos, quién exporta, límites).
3. **Panel administrativo de consentimientos** (publicar/ver textos, ver supresiones, levantar supresión por ADMIN) sobre los servicios ya auditados.
4. **Formularios de Actividades y Rentals (D-ACT-2)** con `ContactsCaptureService` (anti-enumeración, `requestKey` atada al servidor, captcha/limitador).
5. Evaluar el doble opt-in operativo para contactos sin cuenta (tokens con hash, endpoints, email) y la baja para contactos sin cuenta.

## 5. Decisiones/requisitos pendientes del usuario
- **Revisión jurídica** del texto de consentimiento (preliminar para desarrollo local) y de D-MKT-19 antes de datos reales; publicar el texto con el endpoint ADMIN.
- Permisos exactos de MARKETING sobre contactos (campos visibles, exportación) y política de retención/anonimización (D5; H-6 de M2.1).
- Captcha / limitador persistente para endpoints públicos (hoy en memoria por instancia); `applyRole` toma `tenantId` del body (preexistente).
- Retirar la sección heredada «Comunicaciones» de `/me/account` (M5, junto con la integración de campañas).

## 6. Pruebas y validaciones de partida (todas unitarias; ninguna de integración)
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run` `test:m3-register` (124), `test:m3-contact-sync` (56), `test:m3-consent` (132), `test:consent-schema` (72), `test:consent-service` (142), `test:consent-eligibility` (66), `test:contact-schema` (59), `test:contact-normalization` (76), `test:contacts-capture` (758), `test:contacts-link` (876), `test:marketing-access` (73), `test:marketing-staff-admin` (159), `test:marketing-consumer-separation` (126), `test:marketing-auth-defense` (121), `test:marketing-preferences` (32), `test:admin-campaign-domain` (29), `test:admin-campaign-delivery` (29), `test:v34-e32-auth-unit` (92), `test:web-e32-auth-refresh` (43), `test:web-public-freshness` (66). Builds `shared/api/web/scanner` y lint de `shared/api/scanner` PASS. **FAIL preexistente:** `web:lint` (`vitest`). **NO EJECUTADO:** todo lo que requiera PostgreSQL/HTTP/navegador/Google real: [`../audits/M3_QA_STAGING_CHECKLIST.md`](../audits/M3_QA_STAGING_CHECKLIST.md), [`../audits/M2_1_QA_STAGING_CHECKLIST.md`](../audits/M2_1_QA_STAGING_CHECKLIST.md), [`../audits/M2_QA_STAGING_CHECKLIST.md`](../audits/M2_QA_STAGING_CHECKLIST.md), [`../audits/M1_QA_STAGING_CHECKLIST.md`](../audits/M1_QA_STAGING_CHECKLIST.md) §B.

## 7. Entorno
Windows + Git Bash, sin Python. Los tests de M2/M2.1/M3 usan `apps/api/scripts/contacts-fake-prisma.util.ts` (doble de Prisma con lecturas confirmadas, bloqueos, unicidad, `CHECK`, FK compuestas, triggers del libro, de las intenciones y de los tickets, `updateMany`/`deleteMany`/`count`/`findUnique`; **no es PostgreSQL**). Si el editor muestra errores de tipos Prisma, ejecutar `pnpm --filter api exec prisma generate`; la verdad es `nx run api:lint`. Al escribir ficheros con comillas, apóstrofes o barras invertidas, usar las herramientas de escritura/edición (los `heredoc` fallan). No ejecutar `prisma format` (reformatea todo el `schema.prisma`).

## 8. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy ni aplicación de migraciones). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M4_HANDOFF.md` y `docs/audits/M3_CIERRE.md`. Respeta los 3 cambios preexistentes y los 2 stashes. Autorizo iniciar **M4 — CRM y segmentación**: ejecuta `/iniciar-etapa`, reejecuta las validaciones del §6, resume las decisiones del §5 con tu recomendación y propón un plan por slices **sin tocar `schema.prisma` ni definir migraciones** hasta que yo lo apruebe.
