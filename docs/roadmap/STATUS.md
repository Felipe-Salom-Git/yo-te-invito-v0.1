# Estado actual del proyecto — Yo Te Invito

**Fuente de verdad del estado.** Consolidada el 2026-11-30 (Etapa 3, Slice 2) desde `NEXT_CHAT_HANDOFF` (actualizado 2026-11-28), los cierres de auditoría y evidencia local (Git, `schema.prisma`, código). Backlog abierto: [`BACKLOG.md`](./BACKLOG.md). Decisiones: [`../decisions/DECISIONS.md`](../decisions/DECISIONS.md). Handoff activo: [`../context/NEXT_CHAT_HANDOFF.md`](../context/NEXT_CHAT_HANDOFF.md).

Etiquetas de evidencia: **[código]** verificado en el repositorio · **[doc]** declarado por documentación, no contrastado · **[NV]** no verificado.
«Implementado» = en el código local. «Validado» = tests/QA ejecutados y registrados en un cierre. «Desplegado» = según el operador/doc; **el estado real de producción no se ha verificado** (sin acceso a VPS).

## 1. Referencia Git y entorno [código]

| Dato | Valor |
|---|---|
| Ramas | **Permanentes:** `staging` (trabajo habitual), `main` y `deploy` (protegidas en GitHub: sin borrado, force push ni merge commits; sin PR). Promociones solo por fast-forward y SHA con autorización expresa (`PROJECT_INVARIANTS` S4, S8–S9; informe `audits/INFRA_S4_SKILLS_PERMISOS_GIT.md`). S4 está publicada: `origin/staging` = `3455c63` (2026-11-30); `origin/main` y `origin/deploy` = `5c854f9` [código]. Rama histórica del producto `feat/v1-s03-api-foundation` (HEAD funcional `52033cd`, 2026-11-28): no se modifica. |
| Commit documentado como último desplegado (V3.4 E1–E3) | `b6e67ff` [doc]; **es ancestro de HEAD** [código], HEAD tiene 17 commits posteriores |
| Ref remota local `origin/feat/v1-s03-api-foundation` | = `52033cd` según el último fetch local [código]; el handoff dice «sin push» para E3.1/E3.2: **[NV]** (la ref podría estar desactualizada o el push posterior al handoff) |
| Migraciones en el repo | 116 directorios + `migration_lock.toml`; última `20261128150000_auth_refresh_sessions` [código] |
| Stack | Nx 20 + pnpm 9.14.2, Node 22; `apps/api` (NestJS + Prisma 5.22 + PostgreSQL + BullMQ/Redis), `apps/web` (Next.js 15), `apps/scanner` (Next.js PWA), `packages/shared` |

## 2. Producción [NV: sin acceso]

Según el handoff (cabecera, 2026-11-28): V3.4 E1–E3 **desplegados** en `b6e67ff` con la migración #115; Hotfix E3.1, Etapa 3.2 y la revisión de seguridad pre-deploy están **completos solo en local**; única migración pendiente en producción: #116 (`20261128150000_auth_refresh_sessions`).
Contradicciones internas del handoff (el cuerpo, §4 y §21, conserva texto previo que da por pendiente el deploy de E1–E3 y a producción en 114): el cuerpo es anterior a la cabecera. **Tomar la cabecera como la declaración más reciente, sin tratarla como verificada.**
Pasarela de pagos: ver §5.

**Repositorio del VPS (confirmado por el operador, 2026-11-30, S5):** `/opt/yoteinvito` sigue la rama `deploy` (upstream `origin/deploy`), HEAD `5c854f9` (= `origin/deploy`), working tree limpio; `yti-api`, `yti-web` y `yti-scanner` activos sin reinicios y HTTP 200 en `/health` y web/scanner (`yoteinvito.club`). Es el checkout, **no** la versión ejecutada: el SHA efectivamente desplegado sigue **[NV]** (`deployed_verified = null`). Informe: [`../audits/INFRA_S5_PRODUCCION_A_DEPLOY.md`](../audits/INFRA_S5_PRODUCCION_A_DEPLOY.md).

## 3. Funcionalidad por área

| Área | Implementado [código/doc] | Validado | Desplegado (doc) | Pendiente / deshabilitado |
|---|---|---|---|---|
| Descubrimiento público, navbar, footer, SEO, branding, GEO/Maps | Sí (V2–V3.2) | QA parcial; V3.2/V3.3 QA manual acumulada | Sí (según cierres 2026-05/06 y operador) | QA manual pendiente, ver BACKLOG |
| Eventos / ticketera | Sí (multi-fecha, cambio de fecha, transferencia personal) | Smokes por etapa | Sí | **Ticketera de usuario/productora deshabilitada** (`TICKETING_CREATION_ENABLED=false`) [código]; categoría `event` «comingSoon» [código]; decisión de habilitar Eventos pendiente |
| Gastronomía multi-local, descuentos V3, cortesías, QR Studio, métricas por local | Sí (V3.3 E4–E6, G1–G12) | Tests locales; DB integration parcial; QA manual pendiente | G7.11–G12.4 desplegados según operador (2026-11-02) | QA manual post-deploy; categoría `gastro` «comingSoon» en el test de matriz [código] |
| QR gastro sin límite comercial (V3.4-E1) | Sí | Tests + HTTP scanner 11/11 (cierre) | Sí (cabecera handoff, NV) | QA manual §7 del cierre |
| Mapa gastro interactivo (V3.4-E2) | Sí | Con SDK simulado | Sí (cabecera, NV) | Smoke manual con API key real de Google |
| Mapa gastro — mejoras UX S1–S5 (pin nuevo, portadas, selección con scroll, aviso, modos expandido/pantalla completa) | Sí (local, commits `485cb42`…`d0ecd4e`) | Builds + 25 suites PASS (incl. DB local); Chromium con SDK simulado 313/313 | **No** (local) | QA con Google real e iOS; diagnóstico de portadas reales en staging; ver `audits/MAPA_UX_CIERRE.md` |
| Caché / PWA / instalación (V3.4-E3) | Sí | Tests + builds | Sí (cabecera, NV) | QA en dispositivos reales; deploy requiere limpiar `fetch-cache` |
| Hotfix E3.1 (locales gastro / sesión vencida) | Sí | Tests + builds | **No** (local) | Confirmar 401 en DevTools de prod; deploy solo web |
| Sesión segura con refresh (V3.4-E3.2) + revisión pre-deploy | Sí | 33 unit + 38 web/scanner + 70 HTTP/PostgreSQL (cierre) | **No** (local) | Deploy con migración #116; QA manual en navegador/dispositivo |
| Scanner V3 (username, short codes, offline, PDF) | Sí | Parcial (Scanner DB de Actividades **NO EJECUTADO**) | Sí | QA de puerta real |
| Actividades + cupones QR | Sí (admin-only V1) | Dispatch/unit; DB **NO EJECUTADO** | Parte de la tanda V3.3 desplegada [NV] | Diferidos: Studio custom, self-service operador |
| Campañas Email / WhatsApp | Email sí; WhatsApp **NOT CONFIGURED** | Redis/SMTP live **NO EJECUTADO** | [NV] | Proveedor WhatsApp, `CAMPAIGN_COMPLETED` audit |
| Liquidaciones / acuerdos por descuento / ledger (Etapa 9 + G10) | Sí | G10: DB integration PASS, ensayo de migración PASS; concurrencia de funding sin script | G10 + G11 + G12 desplegados según operador (2026-11-02) | QA manual G10; cargar contrato de 5 descuentos sin cobertura (dato operativo) |
| Legales (admin, aceptación, footer) | Módulo sí | Smoke legal | Sí | **Contenido legal real por publicar**; hoy bootstrap temporal en prod (doc) |
| Emails transaccionales (DonWeb SMTP) | Sí (catálogo parcial) | Smokes | Sí | Plantillas de pagos/facturación/reset pendientes |
| **Marketing M1** — rol MARKETING (staff interno), `/admin/marketing-staff`, login `/marketing/login`, portal `/marketing`, separación staff/consumidor | Sí (local, commits `b97fc83`…`613c878`; hardening M1.1 `c8c9f02`…`145469e`) | Unitarias (mocks / Prisma en memoria) PASS; **integración con PostgreSQL/HTTP/navegador NO EJECUTADA** | **No** (local; 2 migraciones sin aplicar) | QA de staging pendiente; contactos, campañas y métricas de Marketing «Próximamente» (M2+). Ver `audits/M1_CIERRE.md` |
| **Marketing M2** — base centralizada de contactos (`Contact`, `ContactIdentity`, `ContactInteraction`; captura y vinculación `User↔Contact` como servicios internos) | Sí (local, commits `8b417fc`…`07e47cb` + cierre); sin endpoints ni flujos conectados | Unitarias con Prisma en memoria PASS; **PostgreSQL/HTTP NO EJECUTADOS** | **No** (local; migración `20261202140000_contact_base` sin aplicar) | QA de integración pendiente; consentimientos (M2.1), registro (M3) y portal de contactos (M4) sin iniciar. Ver `audits/M2_CIERRE.md` |
| **Marketing M2.1** — libro centralizado de consentimientos (`CommercialConsentEvent`, `ConsentTextVersion`; `ConsentService`, `CommercialEligibilityService` de solo lectura, contratos de doble opt-in y retención) | Sí (local, commits `988b87e`…`e02185e` + cierre); servicios internos sin endpoints y **sin integrar** (audiencia nueva = 0; `UserMarketingPreference`, baja por token, worker y audiencias intactos) | Unitarias con Prisma en memoria PASS; **PostgreSQL/HTTP NO EJECUTADOS** | **No** (local; migración `20261202150000_commercial_consent_ledger` sin aplicar) | QA de integración pendiente; registro 18+ y reconfirmación (M3), integración con campañas (M5). Ver `audits/M2_1_CIERRE.md` |
| **Marketing M3** — registro de consumidores (datos obligatorios, 18+, teléfono E.164), intenciones de consentimiento, onboarding Google con ticket, vinculación perezosa `User↔Contact`, «Completá tu perfil», confirmación/reconfirmación/revocación del titular, bajas compatibles (solo sentido de baja), textos de consentimiento (ADMIN) y auditoría transaccional | Sí (local, commits `e5f13f5`…`56e183c`); registra `ConsentModule`; el worker y las audiencias **no** cambian (audiencia nueva = 0) | Unitarias con Prisma en memoria PASS; builds PASS; **PostgreSQL/HTTP/navegador NO EJECUTADOS** | **No** (local; migración `20261202160000_m3_consumer_onboarding` sin aplicar) | QA de integración pendiente; revisión jurídica de los textos antes de usuarios reales; CRM/segmentación (M4); campañas sobre el libro (M5). Ver `audits/M3_CIERRE.md` |
| **Marketing M4** — CRM de solo lectura para ADMIN/MARKETING (listado enmascarado, ficha e historial auditados, filtros combinables, elegibilidad por lotes), segmentos compartidos dinámicos, vista de destinatarios elegibles (sin descarga, con cuota y auditoría) e indicadores reales del dashboard | Sí (local, commits `6760e65`…cierre; migración `20261202170000_marketing_segments` **sin aplicar**) | Unitarias con Prisma en memoria y escaneo de fuentes; builds PASS | **NO**: sin PostgreSQL/HTTP/navegador | Cierre `audits/M4_CIERRE.md`; QA `audits/M4_QA_STAGING_CHECKLIST.md` (incluye rendimiento); sin exportación ni envío (M5) |
| **Marketing M5.1** — portal visual de campañas Email: lista con filtros, editor de bloques accesible, selector `PUBLICATION` (incluye locales gastronómicos), vista previa del servidor en iframe aislado, plantillas con versiones, audiencias (coincidentes vs elegibles), confirmación explícita, calendario, resultados reales y reenvío manual, remitentes; historial heredado de ADMIN en solo lectura; **motor heredado retirado por completo (D-MKT-54: 410 `LEGACY_ENGINE_RETIRED`, sin interruptor)**; rechazo del opt-in heredado; motivos de exclusión en el resumen de confirmación | Sí (local, commits `b04fc34`…cierre; **sin migraciones nuevas**) | Unitarias y estáticas (lógica pura, Prisma en memoria); builds y lint PASS | **NO**: sin PostgreSQL/Redis/SMTP/HTTP/navegador; **envío real deshabilitado** | Cierre `audits/M5_1_CIERRE.md`; QA `audits/M5_1_QA_STAGING_CHECKLIST.md`; handoff `context/M5_2_HANDOFF.md` |
| **Marketing M5** — campañas Email del portal Marketing (backend): limitador distribuido Redis (falla cerrado), plantillas de bloques versionadas, bloque `PUBLICATION`, remitentes autorizados por el servidor, confirmación explícita, audiencias desde filtros congelados, reevaluación de consentimiento antes de cada intento, bajas por token derivado (solo hash) y `List-Unsubscribe`, motor con reconciliador, reintentos con resultado incierto explícito, cancelación, reenvío manual y métricas operativas; motor heredado de ADMIN cerrado por defecto | Sí (local, commits `08394c1`…cierre; migración `20261202180000_marketing_campaigns` **sin aplicar**) | Unitarias con Prisma en memoria, limitador en memoria y proveedor/cola simulados; builds PASS | **NO**: sin PostgreSQL/Redis/SMTP/HTTP/navegador; **envío real deshabilitado** | Cierre `audits/M5_CIERRE.md`; QA `audits/M5_QA_STAGING_CHECKLIST.md`; interfaz visual, calendario, retiro de lo heredado y «Comunicaciones»: M5.1 (`context/M5_1_HANDOFF.md`) |
| Reviews V2, referidos V2, portal usuario `/me/*`, notificaciones in-app/PUSH | Sí | Smokes | Sí | Ver BACKLOG |

## 4. Decisiones cerradas relevantes por etapa

Ver [`DECISIONS.md`](../decisions/DECISIONS.md) (arquitectura/tenancy, auth y sesión, gastro, QR/Scanner, actividades, tickets, liquidaciones, marketing, pagos, legales, DB, producción).

## 5. Pasarela de pagos — contradicción abierta [NV]

- Checkout con provider `DEMO` operativo y no eliminable [código/doc].
- Getnet Web Checkout Redirect: código implementado con webhook, reconciliación y fulfillment único; documentación de `payments/` lo describe como integrado con deploy/re-prueba pendientes.
- `Checklist_Unificada_Depurada`, `AI_ENTRYPOINT` (histórico) y `CONTEXT_PENDIENTES` (histórico) afirman «Getnet abandonado como implementación activa — nueva pasarela TBD», y la ticketera de usuario está deshabilitada.
- No hay evidencia local para decidir cuál rige en producción. Requiere confirmación del operador antes de planificar pagos.

## 6. Próximo trabajo funcional previsto

**Infraestructura Git/Claude (S4):** completa en local, pendiente de publicar en `staging` (`BACKLOG` L); la corrección F1 de permisos ya está instalada (settings de proyecto idéntico a `settings.project.s45.proposed.json`). Producción efectiva (`deployed_verified`) **no registrada**: solo la confirma el operador.

**Marketing:** M1, M1.1 y **M2** (base de contactos, servicios internos) **cerrados en desarrollo local — QA de integración pendiente** (`audits/M1_CIERRE.md`, `audits/M2_CIERRE.md`; checklists `audits/M1_QA_STAGING_CHECKLIST.md`, `audits/M2_QA_STAGING_CHECKLIST.md`); **M2.1** (libro centralizado de consentimientos, servicios internos sin integrar) **cerrada en desarrollo local — QA de integración pendiente** (`audits/M2_1_CIERRE.md`, `audits/M2_1_QA_STAGING_CHECKLIST.md`); **M3** (registro de consumidores, onboarding Google, «Completá tu perfil», consentimiento del titular) **cerrada en desarrollo local — QA de integración pendiente** (`audits/M3_CIERRE.md`, `audits/M3_QA_STAGING_CHECKLIST.md`); M4 (CRM y segmentos) y **M5 (campañas Email, backend; envío real deshabilitado)** **cerradas en desarrollo local — QA de integración pendiente** (`audits/M4_CIERRE.md`, `audits/M5_CIERRE.md`, `audits/M5_QA_STAGING_CHECKLIST.md`); próxima etapa **M5.1 — portal visual**, sin iniciar y a la espera de aprobación (`context/M5_1_HANDOFF.md`).

No definido por este documento (decisión del operador y ChatGPT). Líneas abiertas identificadas en las fuentes, sin priorizar: deploy de E3.1 + E3.2 con migración #116; QA manual acumulada (V3.2, V3.3, G7–G12, V3.4); habilitar Eventos al público; definir pasarela de pagos; publicar legales; deuda diferida de Etapas 6–9. Detalle: [`BACKLOG.md`](./BACKLOG.md).

## 7. Cómo mantener este archivo

Actualizar al cerrar cada hito: mover filas entre «Implementado / Validado / Desplegado» solo con evidencia citada (commit, cierre de auditoría, confirmación del operador con fecha).
