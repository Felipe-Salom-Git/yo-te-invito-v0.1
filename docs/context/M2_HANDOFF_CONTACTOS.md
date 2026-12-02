# Handoff — de M1 (cerrada local) a M2: Base centralizada de contactos

Documento para retomar sin la conversación original. Remite a archivos; no copia conversaciones. **No se inició M2 ni se definió ninguna migración nueva.** Requiere aprobación expresa del usuario para empezar.

## 1. Objetivo y etapa
- **M1 — Marketing: rol, autorización y portal interno:** **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** ([`../audits/M1_CIERRE.md`](../audits/M1_CIERRE.md)).
- **M2 (siguiente, sin iniciar): base centralizada de contactos** — capturar y consolidar contactos (con y sin cuenta) con identidad, deduplicación, procedencia, consentimientos por canal y visibilidad por tenant. Hoy **no existe** ningún modelo de contacto/lead/suscriptor ([`../audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md`](../audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md) y diagnóstico M0 resumido abajo).

## 2. Estado del repositorio
- Rama `staging` (local; **sin push, sin deploy**). Commits de M1: `b97fc83` … `613c878` + cierre documental; hardening M1.1: `c8c9f02` (S1), `6afd59b` (S2), `19f7164` (S3), `4910fe8` (plan S4) + el commit de cierre de M1.1 (el último de `git log`) (`git log --oneline 3ea01f6..HEAD`).
- Cambios preexistentes que **no** son de Marketing y se preservan: `packages/shared/src/benefit-settlement-operations.assert.ts` (modificado), `.claude/settings.json.20261130_180329.bak` y `.cursorignore` (sin seguimiento), y 2 stashes. No incluirlos en commits.
- **Migraciones sin aplicar** (nunca `migrate dev`; solo `migrate deploy` por el operador): `20261202120000_marketing_role`, `20261202130000_marketing_staff_account`.
- Entorno: `node_modules` reparado (S1); el VPS staging aún no está operativo.

## 3. Decisiones cerradas relevantes (en [`../decisions/DECISIONS.md`](../decisions/DECISIONS.md) §7)
- D-MKT-1/2: transaccional ≠ marketing; consentimiento `UserMarketingPreference` (EMAIL y WhatsApp independientes, sin opt-in por defecto ni backfill); baja por token; campañas `AdminCampaign*` con cola `campaign-emails`; sin tracking. D-MKT-3: WhatsApp no configurado.
- D-MKT-5…11 (M1): staff MARKETING independiente de la cuenta personal, ADMIN gestiona; **MARKETING no es contacto comercial ni destinatario de campañas** (excluido por rol); `MarketingGuard` admite MARKETING y ADMIN; portal `/marketing`.
- Reglas permanentes: A6 (transaccional ≠ marketing), A5 (autorización en servidor), P7 (`excursion` = Actividades), D-ACT-2 (consultas/reservas/notificaciones al operador de Actividades están **diferidas**: reabrirlas requiere decisión nueva).
- Alcance futuro del portal ya registrado (sin implementar): contactos, buscador/filtros, segmentación, segmentos guardados, listados autorizados, cumpleaños, campañas Email/WhatsApp, plantillas, calendario, métricas e historial ([`../roadmap/BACKLOG.md`](../roadmap/BACKLOG.md) §F). Reglas: **MARKETING no elimina contactos, no modifica arbitrariamente datos personales ni consentimientos**; exportación y envío se definen en sus etapas; mínimo privilegio y denegación por defecto.

## 4. Trabajo realizado en M1 (resumen; detalle en los informes)
- Rol, migraciones, tipos: [`S1`](../audits/M1_S1_MARKETING_ROLE.md). Guard y revocación: [`S2`](../audits/M1_S2_MARKETING_GUARD.md). Cuentas de staff, login, separación staff/consumidor: [`S3`](../audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md). Portal: [`S4`](../audits/M1_S4_MARKETING_PORTAL.md). Auditoría y correcciones: [`S5`](../audits/M1_AUDITORIA_INTEGRAL.md).
- Módulos: [`marketing-access`](../modules/marketing-access.md), [`marketing-staff-accounts`](../modules/marketing-staff-accounts.md), [`marketing-portal`](../modules/marketing-portal.md).
- Piezas reutilizables para M2: `MarketingGuard` + `@CurrentMarketingContext()` (tenant confiable desde DB; todo endpoint de Marketing debe usar `@UseGuards(JwtOrDevAuthGuard, MarketingGuard)`), `NotStaffAccountGuard`, patrón de idempotencia `requestKey`+P2002 (gastro claims), `AuditService` (`AuditAction` requiere migración al añadir valores), contrato en `packages/shared/src/schemas/`, portal con navegación «Próximamente» (`lib/marketing/marketingNavConfig.ts`).

## 5. Validaciones
- **PASS** (unitarias, mocks / Prisma en memoria): portal 317, access 73, staff-admin 159, consumer-separation 126, regresión auth/web/campañas, builds y lint ([`M1_CIERRE.md`](../audits/M1_CIERRE.md) §6).
- **FAIL preexistente:** `web:lint` (solo `vitest`).
- **NO EJECUTADO / BLOQUEADO:** todo lo que requiere PostgreSQL migrado, HTTP real, navegador o SMTP/Redis: checklist [`M1_QA_STAGING_CHECKLIST.md`](../audits/M1_QA_STAGING_CHECKLIST.md). **No se verificó** que la web adjunte el Bearer en el checkout ni el comportamiento real de `refreshSession` con staff revocado.

## 6. Pendientes, riesgos y bloqueos
- **Independientes de M2** (registrados en `BACKLOG.md` §M): `RolesGuard` global fail-open; migración histórica `20260324103000_referrer_self_onboarding_fields` ausente; error de `vitest`; auditoría de reclamos públicos para SCANNER; tema claro; integración en VPS staging.
- Resueltos en M1.1 ([`M1_1_HARDENING_CIERRE`](../audits/M1_1_HARDENING_CIERRE.md)): hooks `me/*` para MARKETING, uploads/geo, métricas de visitas, auditoría transaccional. **Abiertos:** defensa en profundidad en `auth/` (**plan pendiente de autorización**: [`M1_1_S4_AUTH_DEFENSA_PROFUNDIDAD_PLAN`](../audits/M1_1_S4_AUTH_DEFENSA_PROFUNDIDAD_PLAN.md)); accesibilidad residual (diferida al QA visual). **Requisitos bloqueantes del QA de staging** (checklist §B): checkout con Bearer, `refreshSession` con staff revocada, atomicidad real, pruebas reales de autenticación/aislamiento/revocación.
- **Riesgos de M2 a vigilar** (del diagnóstico M0): datos personales de contactos sin cuenta (base legal, consentimiento con evidencia IP/UA/versión del texto/fuente, retención y anonimización: hoy solo hay borrado físico por ADMIN, sin anonimización ni borrado autoservicio); `User.preferences` JSON guarda `dateOfBirth`/`city` (no consultable ni indexable); la unicidad de `User` es `(tenantId,email)` y el `username` es global; el login multi-tenant sin `tenantId` busca por email global; `DEFAULT_TENANT` `tenant-demo` hardcodeado en web y API; `Order.buyerEmail` y los reclamos con `userId` nulo son fuentes de contactos **sin** opt-in; zona gris de las alertas `FOLLOWED_*` (transaccional vs. marketing); falta `List-Unsubscribe` y lista de supresión/bounces; el rate limit es en memoria por instancia.
- Entorno: staging no operativo → cualquier prueba de DB/SMTP/Redis queda bloqueada.

## 7. Próximos pasos (ordenados)
1. El usuario **aprueba expresamente** el inicio de M2 (y, si corresponde, ejecuta antes el checklist de QA de M1 en staging).
2. Ejecutar `/iniciar-etapa` para M2: preflight de rama/estado, lectura de reglas y de este handoff; **sin implementar**.
3. Cerrar con el usuario las **decisiones de producto/legal** que M0 dejó abiertas antes de diseñar el schema: base legal y opt-in para contactos sin cuenta (reabre el alcance de D-MKT-1); modelo de contacto (alternativas A1 tabla central con identidades + consentimiento append-only + supresión, A2 extender `User`, A3 leads por vertical; el diagnóstico recomendó A1); dónde se captura el opt-in (registro y/o formularios); permisos exactos de MARKETING sobre contactos (ver/enmascarar PII, sin borrar ni alterar consentimientos); política de retención/anonimización; si se levanta «sin tracking» (D-MKT-2) y cómo se clasifican las alertas `FOLLOWED_*`; si se reabre D-ACT-2 (consultas de Actividades/Rentals) y quién recibe las consultas.
4. Plan de schema y migración (aditiva) para **aprobación previa** (regla `prisma-db`); recién entonces implementar por slices, con guard `MarketingGuard` en cada endpoint y pruebas unitarias + checklist de integración.
5. Mantener el enfoque por slices pequeños con commit local por slice; sin push ni deploy sin autorización expresa.

## 8. Restricciones vigentes
`CLAUDE.md` del proyecto y [`../rules/PROJECT_INVARIANTS.md`](../rules/PROJECT_INVARIANTS.md) (S1–S9, A1–A7), `PROJECT_RULES.md`, `AI_WORKFLOW_RULES.md`: plan antes de implementar; Prisma/migraciones solo con plan aprobado y nunca aplicadas por el agente; sin acceso a producción ni al VPS; sin push/deploy; cambios en `auth/`, `common/guards/` y `apps/web/lib/auth/` requieren checkpoint y autorización; no ampliar alcance ni reabrir decisiones cerradas sin evidencia técnica; no inventar resultados (PASS / FAIL / NO EJECUTADO / BLOQUEADO).

## 9. Prompt de arranque sugerido
> Retomo Yo Te Invito en la rama `staging`. M1 (Marketing) está cerrada en desarrollo local, con QA de integración pendiente. Lee `CLAUDE.md`, `docs/context/M2_HANDOFF_CONTACTOS.md` y `docs/audits/M1_CIERRE.md`. Aprobada la etapa M2 (base centralizada de contactos), ejecuta `/iniciar-etapa`: verifica Git, resume las decisiones abiertas del §7.3 del handoff y propón un plan por slices **sin implementar ni definir migraciones** hasta mi aprobación.
