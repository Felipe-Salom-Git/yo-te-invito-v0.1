# Handoff autosuficiente — M3 (Registro y «Completá tu perfil») y siguientes

> **SUPERADO (2026-12-02):** M3 se ejecutó en desarrollo local; el handoff vigente es [`M4_HANDOFF.md`](./M4_HANDOFF.md). Este archivo se conserva como contexto histórico.

Para abrir una conversación nueva sin el contexto de M2.1. **M3 NO se inició** y requiere aprobación expresa. Estado: M2.1 **cerrada en desarrollo local, QA de integración pendiente** ([`../audits/M2_1_CIERRE.md`](../audits/M2_1_CIERRE.md)). Etiquetas: **[código]** verificado en el repositorio · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**; migraciones sin aplicar: `20261202120000_marketing_role`, `…130000_marketing_staff_account`, `…140000_contact_base`, `…150000_commercial_consent_ledger`. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones. Cambios ajenos a preservar: `packages/shared/src/benefit-settlement-operations.assert.ts`, `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes.
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/decisions/DECISIONS.md` §7 (D-MKT-1…24), [`../modules/consent.md`](../modules/consent.md), [`../modules/contacts.md`](../modules/contacts.md), [`../audits/M2_1_CIERRE.md`](../audits/M2_1_CIERRE.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe [código]
Servicios internos sin HTTP, **ninguno invocado por un flujo existente** y `ConsentModule` **no** registrado en `AppModule`:
- Contactos (M2): `ContactsCaptureService.capture`, `ContactsLinkService.syncFromAccount`.
- Consentimientos (M2.1): `ConsentService` (`requestConsent`, `grantConsent`, `revokeConsent`, `suppress`, `liftSuppression`, `getEffectiveState`), `ConsentTextService.register` (ADMIN), `CommercialEligibilityService` (`evaluate`, `evaluateMany`; solo lectura), `ContactRetentionService.assess` (solo lectura, recomienda).
- Contratos en `packages/shared/src/consent/` (Zod, `deriveEffectiveConsent`, `evaluateCommercialEligibility`, `classifyContactRetention`, `MIN_COMMERCIAL_AGE = 18`, `DOUBLE_OPT_IN_TOKEN_REQUIREMENTS`).
- `UserMarketingPreference`, `PATCH /me`, la baja por token (`/baja-promos`), el worker y la audiencia de campañas **siguen siendo la única vía productiva**. La audiencia del sistema nuevo es 0.

## 3. Decisiones cerradas que condicionan M3 (no reabrir)
D-MKT-1…18 y **D-MKT-19** (retención, solo contratos), **D-MKT-20** (edad mínima 18; el registro público lo implementa M3), **D-MKT-21** (libro único, evidencia mínima), **D-MKT-22** (heredados `LEGACY_UNVERIFIED`, reconfirmar en M3, sin backfill), **D-MKT-23** (doble opt-in preparado, no operativo), **D-MKT-24** (integración progresiva en M3/M5).

## 4. Alcance propuesto de M3 (a aprobar)
1. **Registro público** con nombre, email, teléfono, ciudad y fecha de nacimiento obligatorios; **rechazar menores de 18** (fecha completa, `calculateAge`, sin persistir la edad); tras crear la cuenta, `syncFromAccount` para tener `Contact` (sin backfill de cuentas existentes). Aceptación de términos separada del consentimiento comercial, **casilla sin premarcar**.
2. **«Completá tu perfil»:** captura de datos faltantes (incl. fecha de nacimiento) con `ContactsCaptureService`/`syncFromAccount`, y **reconfirmación del consentimiento** con `ConsentTextService.register` (texto versionado por ADMIN) + `ConsentService.grantConsent` (`ACCOUNT_SESSION`, `actorUserId` del JWT validado). Sin importar opt-ins heredados.
3. **Endpoints** (primeros que usan los servicios): requisitos de seguridad en [`../modules/consent.md`](../modules/consent.md) §7 y [`../modules/contacts.md`](../modules/contacts.md) §Requisitos (tenant desde el servidor, respuesta uniforme anti-enumeración, `requestKey` atada al servidor, rate limit/captcha, `actorUserId` del JWT, nunca `actorType`/`proof` del cliente). Registrar `ConsentModule` solo cuando exista el primer consumidor.
4. **No** tocar todavía el escritor de preferencias, la baja por token, el worker ni la audiencia (M5, plan aparte).

## 5. Decisiones/requisitos pendientes del usuario
- Texto exacto del consentimiento comercial (y su revisión legal) y quién lo publica (ADMIN con `ConsentTextService`).
- Revisión jurídica de D-MKT-19 antes de datos reales; resolver cómo conservar la «información mínima de la baja» tras anonimizar (H-6) y si las acciones de ADMIN sobre el libro deben duplicarse en `AuditLog` (H-5).
- Doble opt-in operativo (tokens con hash, endpoints, email) y baja para contactos sin cuenta: etapa de campañas Email.
- Formularios de Actividades/Rentals (D-ACT-2), portal de contactos con permisos de MARKETING, segmentación y exportación: M4 y siguientes.

## 6. Pruebas y validaciones de partida (todas unitarias; ninguna de integración)
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run` `test:consent-schema` (72), `test:consent-service` (142), `test:consent-eligibility` (65), `test:contact-schema` (59), `test:contact-normalization` (76), `test:contacts-capture` (758), `test:contacts-link` (876), `test:marketing-access` (73), `test:marketing-staff-admin` (159), `test:marketing-consumer-separation` (126), `test:marketing-auth-defense` (121), `test:marketing-preferences` (32), `test:admin-campaign-domain` (29), `test:admin-campaign-delivery` (29), `test:v34-e32-auth-unit` (92), `test:web-e32-auth-refresh` (43), `test:web-public-freshness` (65). Builds `shared/api/web/scanner` y lint de `shared/api/scanner` PASS. **FAIL preexistente:** `web:lint` (`vitest`). **NO EJECUTADO:** todo lo que requiera PostgreSQL/HTTP/navegador: [`../audits/M2_1_QA_STAGING_CHECKLIST.md`](../audits/M2_1_QA_STAGING_CHECKLIST.md), [`../audits/M2_QA_STAGING_CHECKLIST.md`](../audits/M2_QA_STAGING_CHECKLIST.md), [`../audits/M1_QA_STAGING_CHECKLIST.md`](../audits/M1_QA_STAGING_CHECKLIST.md) §B.

## 7. Entorno
Windows + Git Bash, sin Python. Los tests de contactos y consentimientos usan `apps/api/scripts/contacts-fake-prisma.util.ts` (doble de Prisma con lecturas confirmadas, bloqueos, unicidad, `CHECK`, FK compuestas y triggers del libro; **no es PostgreSQL**) y `consent-fixture.util.ts`. Si el editor muestra errores de tipos Prisma, ejecutar `pnpm --filter api exec prisma generate`; la verdad es `nx run api:lint`. Al escribir ficheros con comillas complejas, usar las herramientas de edición (no `heredoc`/`sed` con escapes). No ejecutar `prisma format` (reformatea todo el `schema.prisma`).

## 8. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy ni aplicación de migraciones). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M3_HANDOFF.md` y `docs/audits/M2_1_CIERRE.md`. Respeta los 3 cambios preexistentes y los 2 stashes. Autorizo iniciar **M3 — Registro y Completá tu perfil**: ejecuta `/iniciar-etapa`, reejecuta las validaciones del §6, resume las decisiones del §5 con tu recomendación y propón un plan por slices **sin tocar `schema.prisma` ni definir migraciones** hasta que yo lo apruebe.
