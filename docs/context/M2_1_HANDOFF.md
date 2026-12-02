# Handoff autosuficiente — M2.1 (consentimientos centralizados) y siguientes

> **SUPERADO (2026-12-02):** M2.1 se ejecutó en desarrollo local; el handoff vigente es [`M3_HANDOFF.md`](./M3_HANDOFF.md). Este archivo se conserva como contexto histórico.

Para abrir una conversación nueva sin el contexto de M2. **M2.1 NO se inició** y requiere aprobación expresa. Estado: M2 **cerrada en desarrollo local, QA de integración pendiente** ([`../audits/M2_CIERRE.md`](../audits/M2_CIERRE.md)). Etiquetas: **[código]** verificado en el repositorio · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**; migraciones sin aplicar: `20261202120000_marketing_role`, `20261202130000_marketing_staff_account`, `20261202140000_contact_base`. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones. Cambios ajenos a preservar: `packages/shared/src/benefit-settlement-operations.assert.ts`, `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes.
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/decisions/DECISIONS.md` §7 (D-MKT-1…18), [`../modules/contacts.md`](../modules/contacts.md), [`../audits/M2_CIERRE.md`](../audits/M2_CIERRE.md), [`../audits/M2_S1_PLAN_CONTACTOS.md`](../audits/M2_S1_PLAN_CONTACTOS.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe [código]
Servicios internos sin HTTP: `ContactsCaptureService.capture` y `ContactsLinkService.syncFromAccount` (`apps/api/src/modules/contacts/`), contratos Zod y utilidades en `packages/shared/src/contacts/` (teléfono por la subruta `@yo-te-invito/shared/phone`). Modelo: `Contact` (datos con procedencia `CAPTURED`/`ACCOUNT`, vínculo opcional a `User`), `ContactIdentity` (email/teléfono, verificada o no; email activo único por tenant; teléfono compartible; una primaria activa por tipo), `ContactInteraction` (historial append-only **estructurado**). **No hay consentimiento, ni endpoints, ni backfill, y ningún flujo existente los usa.** Los contactos **no** son elegibles para campañas: `campaign-audience.service` solo consulta `User` con opt-in.

## 3. Decisiones cerradas que condicionan M2.1 (no reabrir)
D-MKT-1 (consentimiento por canal, sin opt-in por defecto, sin backfill), D-MKT-2 (sin tracking), D-MKT-5…12 (MARKETING = staff interno, excluido de campañas y de contactos), **D-MKT-13…18** (M2). D-MKT-15: el consentimiento **no** se duplica en `Contact`; la centralización se resuelve en M2.1.

## 4. Alcance propuesto de M2.1 (a aprobar)
1. **Libro de consentimientos único** (append-only, por canal EMAIL/WhatsApp) que cubra cuentas y contactos sin cuenta, con evidencia (IP, user agent, versión del texto, canal de captura) — patrón `UserLegalAcceptance`. Referencia `contactId` y/o `userId`; migrar `UserMarketingPreference` **sin romper** el worker ni las bajas por token existentes (compatibilidad y sin backfill automático: decisión del usuario).
2. Base legal y texto de opt-in para contactos sin cuenta (decisión legal pendiente, antes de implementar).
3. Supresión comercial separada de la eliminación de datos personales (lista de supresión, baja sin cuenta, `List-Unsubscribe`, bounces/complaints → etapa de campañas Email, D8).
4. Elegibilidad de campañas sobre el libro (no sobre `Contact`), con exclusión por rol de staff como hoy.

## 5. Decisiones/requisitos pendientes del usuario
- **Política de retención, anonimización y supresión** (D5) antes de captar datos reales; el esquema ya la admite (`anonymizedAt`, `payloadHash`/`actorUserId` anulables), la lógica no existe.
- **Edad mínima y elegibilidad comercial de menores** (D3) antes del registro y los consentimientos.
- Registro público con nombre, email, teléfono, ciudad y fecha de nacimiento obligatorios, «Completá tu perfil», formularios de Actividades/Rentals (D-ACT-2), portal de contactos con permisos de MARKETING, segmentación y exportación: etapas **M3/M4** posteriores.
- Requisitos para cualquier endpoint que use los servicios de contactos: [`../modules/contacts.md`](../modules/contacts.md) §Requisitos (tenant desde el servidor, respuesta uniforme anti-enumeración, `requestKey` atada al servidor, rate limit/captcha, país del teléfono explícito).

## 6. Pruebas y validaciones de partida (todas unitarias; ninguna de integración)
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run` `test:contact-schema` (59), `test:contact-normalization` (76), `test:contacts-capture` (758), `test:contacts-link` (876), `test:marketing-access` (73), `test:marketing-staff-admin` (159), `test:marketing-consumer-separation` (126), `test:marketing-auth-defense` (121), `test:marketing-preferences` (32), `test:admin-campaign-domain` (29), `test:admin-campaign-delivery` (29), `test:v34-e32-auth-unit` (92), `test:web-e32-auth-refresh` (43), `test:web-public-freshness` (65). Builds `shared/api/web/scanner` y lint de `shared/api/scanner` PASS. **FAIL preexistente:** `web:lint` (`vitest`). **NO EJECUTADO:** todo lo que requiera PostgreSQL/HTTP/navegador: [`../audits/M2_QA_STAGING_CHECKLIST.md`](../audits/M2_QA_STAGING_CHECKLIST.md) y [`../audits/M1_QA_STAGING_CHECKLIST.md`](../audits/M1_QA_STAGING_CHECKLIST.md) §B.

## 7. Entorno
Windows + Git Bash, sin Python. `libphonenumber-js` 1.13.17 ya está en `pnpm-lock.yaml` y en `node_modules`. Los tests de contactos usan `apps/api/scripts/contacts-fake-prisma.util.ts` (doble de Prisma con lecturas confirmadas, bloqueos, unicidad y `CHECK`; **no es PostgreSQL**); reutilizarlo para M2.1 y ampliarlo con el libro de consentimientos. Si el editor muestra errores de tipos Prisma, ejecutar `pnpm --filter api exec prisma generate`; la verdad es `nx run api:lint`. Al escribir ficheros con comillas complejas, usar las herramientas de edición (no `heredoc`/`sed` con escapes).

## 8. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy ni aplicación de migraciones). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M2_1_HANDOFF.md` y `docs/audits/M2_CIERRE.md`. Respeta los 3 cambios preexistentes y los 2 stashes. Autorizo iniciar **M2.1 — consentimientos centralizados**: ejecuta `/iniciar-etapa`, reejecuta las validaciones del §6, resume las decisiones del §5 con tu recomendación y propón un plan por slices **sin tocar `schema.prisma` ni definir migraciones** hasta que yo lo apruebe.
