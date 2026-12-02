# Handoff autosuficiente — M6 (siguiente etapa de Marketing)

Para abrir una conversación nueva sin el contexto de M5.3. **M6 NO se inició** y requiere aprobación expresa del cierre de M5.3 y de su alcance. Estado: M5, M5.1, M5.2 y **M5.3 cerradas en desarrollo local, QA de integración y de navegador pendientes, envíos (campañas y correos de confirmación) deshabilitados** ([`../audits/M5_3_CIERRE.md`](../audits/M5_3_CIERRE.md), [`../audits/M5_3_QA_STAGING_CHECKLIST.md`](../audits/M5_3_QA_STAGING_CHECKLIST.md)). Etiquetas: **[código]** verificado · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**. **Ocho** migraciones acumuladas sin aplicar (`…120000_marketing_role` … `20261203100000_marketing_external_contacts`); M5.3 no agregó ninguna. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones.
- Commits de M5.3: `b24e9bb` (S1), `3464f27` (S2), `316e769` (S3) y el commit documental de cierre.
- Ajenos a preservar: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`).
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `DECISIONS.md` §7 (D-MKT-1…80), [`../modules/marketing-external-integration.md`](../modules/marketing-external-integration.md), [`../modules/marketing-campaigns.md`](../modules/marketing-campaigns.md), [`../modules/marketing-external-contacts.md`](../modules/marketing-external-contacts.md), [`../audits/M5_3_CIERRE.md`](../audits/M5_3_CIERRE.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe hoy [código]
- **Objetivo comercial:** `MarketingCampaign.objective` con interfaz completa (crear, editar, detalle, duplicar, listado y filtro, calendario, resultados); `NULL` = «Sin clasificar». Solo clasifica.
- **Filtros únicos** (`contactFiltersSchema`) compartidos por CRM, segmentos y campañas, con los nuevos `population` (`REGISTERED`/`EXTERNAL`/`CONVERTED`), `declaredSource` y `confirmation` (`NOT_REQUESTED`/`PENDING`/`EXPIRED`/`CONFIRMED`, leído de `ContactConfirmationRequest`). Etiquetas derivadas en la lista y la ficha (`contact-population.util.ts`).
- **Atajos de audiencia** en el editor (externos, usuarios y mixta elegibles); máximo 5.000 destinatarios por campaña.
- **Indicadores de captación** (`GET /marketing/contacts/captation-stats?days=7|30|90`, sección del tablero) con los mismos filtros que el listado.
- **Campañas de captación** sobre el motor existente (sin motor paralelo): destinatarios por `contactId`/`identityId`, sin `userId`.

## 3. Pendientes bloqueantes antes de enviar a externos
1. **H-12** — **cerrado en implementación y pruebas unitarias** (D-MKT-80): la baja de un contacto externo sin cuenta se registra en el libro (`SUBJECT` sin usuario) y la guarda `UNSUBSCRIBED_LINK` se conserva sin bloquear un consentimiento posterior. Falta su verificación real (checklist sección G de `../audits/M5_3_QA_STAGING_CHECKLIST.md`).
2. **R-17**: revisión jurídica antes de datos reales y de solicitudes de confirmación a importados.
3. QA de integración y de navegador acumulado (M1…M5.3) y configuración del operador (`MARKETING_EMAIL_SENDING_ENABLED`, presupuestos, remitentes, `MARKETING_UNSUBSCRIBE_SECRET`, `API_PUBLIC_URL`, `WEB_APP_URL`, `DOUBLE_OPT_IN_*`, `CONTACT_IMPORT_*`).
4. **Cierre definitivo de M5.3 aprobado (commit 33a3de8).** Requisito añadido al QA (sección G): los contactos externos deben poder pedir de nuevo la baja tras un consentimiento posterior sin depender de recibir otra campaña; hoy no está implementado.

## 4. Candidatos de M6 (a confirmar por el usuario; nada está aprobado)
- **WhatsApp:** proveedor sin elegir (`canSendWhatsAppCampaign()` es `false`); necesita decisión de proveedor, verificación de teléfono, consentimiento por canal (el libro ya modela `WHATSAPP`) y la revisión jurídica correspondiente. Reutilizar el libro, la elegibilidad por lotes y el motor de campañas; nunca un sistema paralelo.
- Fuera de M6 (M7): atribución de conversiones a campañas, entrega efectiva por eventos del proveedor, métricas avanzadas. Sin tracking de aperturas/clics salvo decisión de producto y jurídica.

## 5. Fuera de alcance mantenido
Exportaciones masivas de contactos, constructor de formularios, formularios de Actividades/Rentals, nuevas fuentes automatizadas, eliminación automática de datos, backfill, campañas recurrentes, envíos reales sin QA previo.

## 6. Pruebas y validaciones de partida
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run build`; `pnpm exec nx run <api|shared|scanner>:lint`; `next build` de `web`; en `apps/api`: `test:marketing-population`, `test:marketing-external-campaigns`, `test:web-marketing-{campaigns,contacts,editor,captation}`, más `test:external-contacts*`, `test:double-opt-in*`, `test:web-subscriptions`, `test:marketing-*`, `test:m3-consent`, `test:consent-*`, `test:contacts-*` (41 en la pasada final) y `marketing-staff-admin`, `marketing-consumer-separation`, `rate-limiter`, `legacy-campaign-engine-retired`, `admin-campaign-*`, `web-public-freshness`. Todas unitarias o estáticas; **NO EJECUTADO** lo que requiera PostgreSQL/Redis/BullMQ/SMTP/HTTP/navegador. Errores preexistentes fuera de alcance: `web:lint` (`vitest`) y `smoke-user-portal.ts(635)`.

## 7. Entorno
Windows + Git Bash, sin Python. El doble `contacts-fake-prisma.util.ts` (con triggers/CHECK reimplementados) **no es PostgreSQL**; `marketing-read-fake.util.ts` agrega relaciones `some/none` (incluye `confirmationRequests`). En la herramienta de shell las comillas invertidas dentro de `heredoc`/`node -e` y los `\n` de literales se alteran: escribir ficheros con las herramientas de edición (o con un script escrito con `Write`). Los `*.assert.ts` corren con `tsx` **sin comprobar tipos**: valide también con `next build`/`tsc`. Dependencias de importación fijadas: `csv-parse` 7.0.3 y `read-excel-file` 9.3.17. No ejecutar `prisma format`.

## 8. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy, aplicación de migraciones ni envíos reales). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M6_HANDOFF.md` y `docs/audits/M5_3_CIERRE.md`. Respeta los cambios ajenos y los 2 stashes. Apruebo el cierre definitivo de M5.3 (H-12 ya resuelto en local). Autorizo iniciar **M6** con este alcance: […]. Ejecuta `/iniciar-etapa`, reejecuta las validaciones del §6 y propón un plan por slices **sin migraciones ni dependencias nuevas salvo que las justifiques y yo las apruebe**.
