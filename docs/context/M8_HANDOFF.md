# Handoff autosuficiente — M8 (auditoría integral de Marketing con Docker local)

Para abrir una conversación nueva sin el contexto de M7. **M8 NO se inició** y requiere aprobación expresa del cierre de M7 y de su alcance. Estado: M1…M5.3 y **M7 cerradas en desarrollo local; QA de integración y de navegador pendientes; envíos y correos de confirmación deshabilitados; presupuestos en cero** ([`../audits/M7_CIERRE.md`](../audits/M7_CIERRE.md), [`../audits/M7_QA_STAGING_CHECKLIST.md`](../audits/M7_QA_STAGING_CHECKLIST.md)). Etiquetas: **[código]** verificado · **[NV]** no verificado/no ejecutado.

## 1. Orden vigente del roadmap
**M8** (esta) → **M9** preparación del despliegue en producción → **M9.1** QA manual del operador y validación con el cliente → **M6** WhatsApp (postergada; [`M6_HANDOFF`](./M6_HANDOFF.md) sigue válido). El VPS de staging no es requisito. M8 usa **servicios reales aislados en Docker local**; el agente no accede a producción ni a VPS.

## 2. Dónde estás
- Rama `staging` local, **sin push ni deploy**. **Ocho** migraciones acumuladas sin aplicar (`…120000_marketing_role` … `20261203100000_marketing_external_contacts`); M7 no agregó ninguna. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; en M8 solo `prisma migrate deploy` **contra la base de Docker local y con autorización expresa**.
- Commits de M7: `8f23011` (S1), `67d3425` (S2), `7921c89` (S3) y el commit documental de cierre.
- Ajenos a preservar: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`).
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `DECISIONS.md` §7 (D-MKT-1…86), [`../modules/marketing-analytics.md`](../modules/marketing-analytics.md), [`../audits/M7_CIERRE.md`](../audits/M7_CIERRE.md), los cierres y checklists M1…M5.3 y este archivo. Compilar `shared` antes que el resto.

## 3. Qué existe hoy [código]
Marketing completo en local: rol y portal (M1), consentimientos y libro (M2/M3), CRM, segmentos y listados (M4), campañas Email, plantillas, remitentes, resultados y calendario (M5/M5.1), contactos externos, importación y doble opt-in (M5.2), objetivos, filtros de población y captación (M5.3, H-12 resuelto en local) y **métricas** (M7): `GET /marketing/analytics/:category` (solo lectura) y `/marketing/metricas`. Sin WhatsApp, tracking, exportaciones ni atribución.

## 4. Alcance candidato de M8 (a confirmar por el usuario; nada está aprobado)
1. **Entorno aislado:** PostgreSQL y Redis reales (y un receptor SMTP de pruebas) en Docker local, sin credenciales reales ni correos a terceros. Definir qué imágenes/archivos Compose se crean (revisar si implican alguna dependencia: **no instalar sin autorización**).
2. **Riesgo de migración e integridad de la base:** aplicar las 8 migraciones sobre una base vacía y sobre una copia con datos sembrados; comprobar CHECK, triggers del libro append-only (`actor_rules`, `SUBJECT` sin usuario de H-12), claves únicas, índices y rollback/recuperación; revisar el SQL de cada migración antes de aplicarla.
3. **Auditoría de cada etapa** (M1…M7) con los checklists acumulados: SQL real de filtros (`population`, `confirmation`, `declaredSource`, `consentStatus`, `eligibleEmail`), elegibilidad individual vs. lote, doble opt-in, baja por enlace (H-12 y su requisito de nueva baja tras un consentimiento posterior), importaciones, campañas con SMTP de pruebas (reintentos, reenvíos, cancelación, límites y presupuestos), limitador distribuido (Lua), BullMQ y worker.
4. **Rendimiento (H-17/H-18):** `EXPLAIN (ANALYZE)` de los conteos por fecha de `marketing-analytics` con volumen realista; decidir qué índices proponer (la migración requiere autorización aparte).
5. **Navegador:** recorrido del portal (M1…M7), 360 px, accesibilidad, estados de carga/error.
6. Informe de hallazgos con severidad, evidencia PASS/FAIL/NO EJECUTADO y recomendaciones para M9.

## 5. Pendientes bloqueantes antes de datos reales o envíos
R-17 (revisión jurídica); verificación real de H-12; configuración del operador (`MARKETING_EMAIL_SENDING_ENABLED`, presupuestos, remitentes, `MARKETING_UNSUBSCRIBE_SECRET`, `API_PUBLIC_URL`, `WEB_APP_URL`, `DOUBLE_OPT_IN_*`, `CONTACT_IMPORT_*`); QA acumulado M1…M7.

## 6. Fuera de alcance mantenido
Producción, VPS, deploy, push (salvo autorización), WhatsApp, tracking de aperturas/clics, atribución, exportaciones masivas, formularios personalizados, backfill, envíos reales, nuevas dependencias y migraciones sin autorización.

## 7. Pruebas y validaciones de partida
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run build`; `pnpm exec nx run <api|shared|scanner>:lint`; `next build` de `web`; en `apps/api`: `test:marketing-analytics-pure`, `test:marketing-analytics-services`, `test:web-marketing-analytics`, más `test:marketing-*`, `test:consent-*`, `test:contacts-*`, `test:external-contacts*`, `test:double-opt-in*`, `test:m3-consent`, `test:recipient-unsubscribe-external`, `test:rate-limiter`, `test:legacy-campaign-engine-retired`, `test:admin-campaign-*`, `test:web-marketing-*`, `test:web-subscriptions`, `test:web-public-freshness` (48 en la pasada final de M7: 48/48). Todas unitarias o estáticas: **NO EJECUTADO** lo que requiera PostgreSQL/Redis/BullMQ/SMTP/HTTP/navegador. Error preexistente fuera de alcance: `web:lint` (`vitest`).

## 8. Entorno
Windows + Git Bash, sin Python. Los dobles en memoria (`contacts-fake-prisma.util.ts`, `marketing-read-fake.util.ts`, `analytics-fake-prisma.util.ts`) **no son PostgreSQL**. En la herramienta de shell las comillas invertidas, las barras invertidas y `\|` de `sed` se alteran: escribir ficheros con las herramientas de edición. Los `*.assert.ts` corren con `tsx` **sin comprobar tipos**: valide también con `next build`/`tsc`. Dependencias de importación fijadas: `csv-parse` 7.0.3 y `read-excel-file` 9.3.17. No ejecutar `prisma format`.

## 9. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push ni deploy). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M8_HANDOFF.md` y `docs/audits/M7_CIERRE.md`. Respeta los cambios ajenos y los 2 stashes. Apruebo el cierre de M7. Autorizo iniciar **M8** con este alcance: […] y, dentro de él, levantar PostgreSQL/Redis/SMTP de pruebas en Docker local y aplicar las migraciones **solo en esa base aislada**. Ejecuta `/iniciar-etapa`, reejecuta las validaciones del §7 y propón un plan por slices **sin dependencias nuevas ni migraciones nuevas salvo que las justifiques y yo las apruebe**.
