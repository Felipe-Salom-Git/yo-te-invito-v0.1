# Handoff autosuficiente — M5 (Campañas Email) y siguientes

> **Actualización:** M5 se ejecutó en local (cierre [`../audits/M5_CIERRE.md`](../audits/M5_CIERRE.md)); continuar con [`M5_1_HANDOFF.md`](./M5_1_HANDOFF.md). Este archivo se conserva como contexto del arranque de M5.

Para abrir una conversación nueva sin el contexto de M4. **M5 NO se inició** y requiere aprobación expresa. Estado: M4 **cerrada en desarrollo local, QA de integración y rendimiento pendientes** ([`../audits/M4_CIERRE.md`](../audits/M4_CIERRE.md)). Etiquetas: **[código]** verificado en el repositorio · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**; migraciones sin aplicar: `20261202120000_marketing_role`, `…130000_marketing_staff_account`, `…140000_contact_base`, `…150000_commercial_consent_ledger`, `…160000_m3_consumer_onboarding`, `20261202170000_marketing_segments`. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones. Cambios ajenos a preservar: `.claude/settings.json.20261130_180329.bak`, `.cursorignore`, y los 2 stashes. (`packages/shared/src/benefit-settlement-operations.assert.ts`: diferencia solo de saltos de línea CRLF en el disco; Git ya no la lista como modificada.)
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/decisions/DECISIONS.md` §7 (D-MKT-1…38), [`../modules/marketing-contacts.md`](../modules/marketing-contacts.md), [`../modules/consent.md`](../modules/consent.md), [`../modules/consumer-profile.md`](../modules/consumer-profile.md), [`../audits/M4_CIERRE.md`](../audits/M4_CIERRE.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe de M4 [código]
- **CRM de solo lectura** (`/marketing/contacts`, `/:id`, `/:id/interactions`, `/recipients`, `/stats`) y **segmentos compartidos dinámicos** (`/marketing/segments*`) para ADMIN y MARKETING; web en `/marketing/contactos`, `/segmentos`, `/destinatarios` y dashboard con indicadores reales.
- `ContactEligibilityBatchService`: elegibilidad por lotes con las mismas funciones puras que `CommercialEligibilityService` (equivalencia probada con Prisma en memoria). Es la pieza reutilizable para armar audiencias.
- `MarketingAudit`, `MarketingQuota`, máscaras (`maskEmail`/`maskPhone`), contratos `ContactFilters` y `segmentFiltersSchema` en `packages/shared/src/marketing/`.
- **No hay exportación ni descarga** y **no hay envío**: la vista de destinatarios es consulta paginada, enmascarada, con cuota y auditoría.

## 3. Decisiones cerradas que condicionan M5 (no reabrir)
D-MKT-1…31 (ver M4_HANDOFF anterior) y **D-MKT-32** (solo lectura, enmascarado en backend), **33** (segmentos compartidos/dinámicos), **34** (destinatarios sin descarga, cuota, auditoría), **35** (auditoría sin PII; fallo de auditoría = sin datos), **36** (elegibilidad híbrida, tope 5.000, sin parciales), **37** (búsqueda sin `pg_trgm`), **38** (migración de segmentos).

## 4. Alcance propuesto de M5 (a aprobar)
1. **Campañas Email** que consuman `ContactEligibilityBatchService`/`CommercialEligibilityService` como **única** fuente de elegibilidad (hoy el worker y las audiencias heredadas siguen leyendo `UserMarketingPreference`: D-MKT-24 exige migrarlos con plan aparte; ninguna campaña nueva sin elegibilidad nueva).
2. **Audiencia de campaña** (congelada y auditada) a partir de un segmento o filtros; quién la prepara y cuánto dura; revalidación en el worker al enviar (D-MKT-2).
3. **Exportaciones** (CSV/Excel) solo con aprobación funcional específica: campos, quién, límites, auditoría, caducidad.
4. Bajas (`List-Unsubscribe`, rebotes, supresión operativa) y bajas de contactos sin cuenta; doble opt-in operativo si se aprueba.
5. Retirar la sección heredada «Comunicaciones» de `/me/account` junto con la integración.

## 5. Decisiones/requisitos pendientes del usuario
- QA de integración y **de rendimiento** de M4 ([`../audits/M4_QA_STAGING_CHECKLIST.md`](../audits/M4_QA_STAGING_CHECKLIST.md)) y de M1–M3; decidir si el tope de 5.000 candidatos se mantiene y si hace falta `text_pattern_ops` para prefijos de email/teléfono o `pg_trgm` para nombre/ciudad (hoy ninguno está autorizado).
- Limitador **persistente** (cuotas y límites de M4 viven en memoria por instancia), captcha en endpoints públicos, `applyRole` toma `tenantId` del body (preexistente).
- Revisión jurídica del texto de consentimiento y de D-MKT-19; política de retención/anonimización (D5).
- Si Marketing puede ver nombre completo + ciudad + edad de personas sin consentimiento (hoy sí, enmascarando email/teléfono): confirmar con el asesor legal.

## 6. Pruebas y validaciones de partida (todas unitarias; ninguna de integración)
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run` `test:marketing-shared`, `test:marketing-eligibility-batch`, `test:marketing-contacts`, `test:marketing-contacts-static`, `test:marketing-segments`, `test:web-marketing-contacts`, `test:web-marketing-portal` (M4) más los de M1–M3 (`test:m3-register`, `test:m3-contact-sync`, `test:m3-consent`, `test:consent-schema`, `test:consent-service`, `test:consent-eligibility`, `test:contact-schema`, `test:contact-normalization`, `test:contacts-capture`, `test:contacts-link`, `test:marketing-access`, `test:marketing-staff-admin`, `test:marketing-consumer-separation`, `test:marketing-auth-defense`, `test:marketing-preferences`, `test:admin-campaign-domain`, `test:admin-campaign-delivery`, `test:v34-e32-auth-unit`, `test:web-e32-auth-refresh`, `test:web-public-freshness`). Builds `shared/api/web/scanner` y lint de `shared/api/scanner`. **FAIL preexistente:** `web:lint` (`vitest` no instalado: `lib/categories/subcategoryRailThreshold.test.ts`). **NO EJECUTADO:** todo lo que requiera PostgreSQL/HTTP/navegador: checklists M1–M4 en `docs/audits/`.

## 7. Entorno
Windows + Git Bash, sin Python. Los tests usan `apps/api/scripts/contacts-fake-prisma.util.ts` (incluye `marketingSegment`) y `marketing-read-fake.util.ts` (consultas `contains`/`startsWith`/`AND`/`OR`/`some`/`none`/`orderBy`/`skip`/`take` y contador de consultas); **no son PostgreSQL**. Si el editor muestra errores de tipos Prisma, `pnpm --filter api exec prisma generate` y reiniciar el servidor TS; la verdad es `tsc --noEmit` y `nx run api:lint`. En la herramienta de shell, **las barras invertidas dentro de `heredoc` se alteran**: escribir ficheros con las herramientas de edición. No ejecutar `prisma format`.

## 8. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy ni aplicación de migraciones). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M5_HANDOFF.md` y `docs/audits/M4_CIERRE.md`. Respeta los cambios ajenos y los 2 stashes. Autorizo iniciar **M5 — Campañas Email**: ejecuta `/iniciar-etapa`, reejecuta las validaciones del §6, resume las decisiones del §5 con tu recomendación y propón un plan por slices **sin tocar `schema.prisma` ni definir migraciones** hasta que yo lo apruebe.
