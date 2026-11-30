> **ARCHIVO HISTÓRICO — no usar como fuente de estado.** NEXT_CHAT_HANDOFF.md (versión completa previa, actualizada por última vez 2026-11-28). Conserva tablas de commits y estado detallado V3.3 Etapas 4–9, G7–G12; el handoff activo es docs/context/NEXT_CHAT_HANDOFF.md.

# Yo Te Invito — Next Chat Handoff

**Actualizado:** 2026-11-28 (V3.4 E1–E3 **desplegados** en producción en `b6e67ff`, incluyendo migración #115; Hotfix E3.1 + Etapa 3.2 + Security Pre-Deploy Review COMPLETE local, sin push ni deploy; única migración pendiente en prod: #116 `20261128150000_auth_refresh_sessions`) · Rama: `feat/v1-s03-api-foundation` · HEAD: ver `git log -1`

Punto de entrada operativo para **V3.3 / V3.4**. Detalle completo: `AI_ENTRYPOINT.md`, `PROJECT_CONTEXT.md`, `CONTEXT_PENDIENTES.md`.

---

## 0. V3.4 — estado

| Etapa | Estado |
|-------|--------|
| **E1 — QR gastronómicos sin límite comercial** | ✅ **COMPLETE** local, **sin push/deploy** — commits `8a0ab42` (auditoría), `5d020dd` (cupo eliminado), `c992b07` (UX), `dc6df89` (tests) + cierre — [`V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING.md`](../../audits/V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING.md). Cada solicitud de un descuento público gastro emite un QR nuevo (sin tope por email). **Migration relajante `20261128120000_gastro_claim_unlimited_requests`** (quita el único `(discountId, email)`, agrega `requestKey` + único `(discountId, email, requestKey)`), aplicada solo en local → repo en **115**. Idempotencia por submit (`requestKey`), ventana antiabuso 20 / 15 min por email (429). Sin cambios: elegibilidad, vigencia, un uso por QR, scanner, shortCode, cortesías, métricas, G10. Tests 57 + 22 (DB) + 13 + regresión 87/87 + HTTP scanner 11/11; 4 builds PASS |
| **E2 — Mapa gastronómico interactivo con pins personalizados** | ✅ **COMPLETE** local, **sin push/deploy, sin migrations** — commits `df078f7` (contrato), `8004d10` (mapa + pins), `728c31c` (tarjetas), `063fdb9` (filtros + responsive) + tests/docs — [`V3_4_E2_GASTRO_MAP_CLOSING.md`](../../audits/V3_4_E2_GASTRO_MAP_CLOSING.md) · doc [`gastro-map.md`](../../components/gastro-map.md). Ruta pública `/gastronomicos/mapa`, `GET /public/gastro-locations/map` (4 queries constantes), un pin por `GastroProfile` con el PNG oficial `public/maps/yti-gastro-pin.png`, clustering propio, tarjeta única → `/gastronomicos/:id`, filtros en cliente, fallback con listado si Google no está. Reutiliza el loader `useGoogleMaps`. Tests: DB 35, geometría 44, filtros/tarjeta 33, layout 28 + regresión 25/25; 4 builds PASS. **Pendiente:** smoke manual con API key real de Google (QA usó SDK simulado) |
| **E3 — Caché, actualizaciones PWA e instalación** | ✅ **COMPLETE** local, **sin push/deploy, sin migrations, sin cambios de Nginx** — commits `ff7fbce` (auditoría), `2f0ac81` (contenido público fresco), `3359c1f` (instalar), `74784b6` (nueva versión) + tests/docs — [`V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md`](../../audits/V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md) · auditoría [`V3_4_E3_CACHE_PWA_AUDIT.md`](../../audits/V3_4_E3_CACHE_PWA_AUDIT.md). Fichas/legal/sitemap sin Data Cache (`PUBLIC_SERVER_FETCH_INIT`), sitemap ƒ (0 `ECONNREFUSED` en build), `PublicContentFreshness` (refetch público activo+vencido al volver a la pestaña, excluye `/checkout`), mutaciones marcan vencido lo público, `QueryIdentityReset`, mapa 60 s, API `Cache-Control: private, no-cache`. «Instalar Yo Te Invito» (nativo / iOS / in-app, oculto si instalada), manifest `id`+`scope`+íconos `/pwa/*`. Banner de versión web + scanner (`/api/app-version` no-store, build id `<sha>-<base36>` o `APP_BUILD_ID`, sin recarga automática, sin bucles, formularios y scanner ocupado protegidos). Tests 65 + 41 + 31 + 46 + regresión 18/18; 4 builds PASS. **Deploy:** limpiar `apps/web/.next/cache/fetch-cache` una vez + curls del cierre §8. **Pendiente:** QA en dispositivos reales (cierre §9) |

| **Hotfix E3.1 — Locales gastro ausentes / caché público** | ✅ **COMPLETE** local, **sin push/deploy, sin migrations, deploy solo web** — commits `1c958df` (repro), `47b4160` (sesión vencida + error ≠ vacío), `32dcbc8` (subcategoría elegida), `a3eae7c` (reintento de descuentos), `b399e3c` (tests) + docs — [`V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md`](../../audits/V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md). Causa raíz: la sesión NextAuth (30 días) sobrevive al token de API (7 días) → `/public/events` 401 en todos los rails mientras descuentos/mapa (sin guard) cargan, y el error se mostraba como «No hay contenido». No era caché. Corrección: `ApiSessionExpiryWatcher` (fin de sesión una vez + toast), 401 sin reinteto, estado de error con «Reintentar» dirigido, umbral ≥5 fuera de la subcategoría elegida. Tests 19 (HTTP+DB) + 48 (web) + regresión 34/34; 4 builds PASS. **Pendiente:** confirmar el 401 en DevTools de producción y consulta read-only de drift (cierre §8) |
| **E3.2 — Renovación segura del token y continuidad de sesión** | ✅ **COMPLETE** local, **sin push/deploy** — commits `c684aba` (auditoría), `579c825` (backend `AuthSession` + rotación multi-instancia + revocación + guards), `0eb698b` (Web + NextAuth JWE server-side + coordinador), `f263ab0` (Scanner V3 `HttpOnly` + busy/offline-safe) + tests/docs — [`V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`](../../audits/V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md). **Migration aditiva `20261128150000_auth_refresh_sessions`** (`User.sessionsRevokedAt` + `AuthSession` solo con hashes SHA-256) aplicada en local → repo en **116**. `accessToken` con `sid` (`15m` Web / `12h` Scanner), refresh opaco rotativo (`7d` idle, techo duro `30d` Web / `14d` Scanner), concurrencia multi-instancia con `SELECT ... FOR UPDATE` + ventana `graceUntil` (10 s) + detección de replay (`TOKEN_REUSE`), permisos/estado verificados en vivo en PostgreSQL, transición temporal para JWT legacy sin `sid` (`AUTH_LEGACY_JWT_UNTIL`), y cero reejecución automática de mutaciones sensibles. Tests: 33 unit + 38 web/scanner + 70 HTTP multi-instancia/PostgreSQL + regresiones G10–G12 y E1–E3.1 PASS; 4 builds PASS |

**Reglas V3.4-E3.2 a respetar:** nunca guardar ni exponer `refreshToken` en texto plano en DB, `session.user`, logs o `localStorage`; nunca reintentar automáticamente mutaciones `POST`/`PUT`/`PATCH`/`DELETE` ya enviadas; verificar siempre usuario activo y rol/tenant actuales en DB en guards y refresh; no extender `absoluteExpiresAt`; respetar `isScannerBusy()` y modo offline (`ScannerOfflineDB` intacto) en Scanner; retirar compatibilidad legacy sin `sid` vía `AUTH_LEGACY_JWT_UNTIL` tras la ventana de transición post-deploy.

**Reglas V3.4-E3.1 a respetar:** un error de carga nunca se muestra como vacío (`resolveCategoryLandingStatus`); «Reintentar» recarga solo queries fallidas, nunca todo el caché; un 401 no se reintenta (`shouldRetryQuery`); el rechazo de Bearer termina la sesión web una sola vez (`ApiSessionExpiryWatcher`, sin `setInterval`); `OptionalJwtOrDevAuthGuard` sigue sin degradar a invitado; el umbral ≥5 aplica solo a los rails extra por subcategoría, no a la subcategoría elegida.

**Reglas V3.4-E3 a respetar:** fetches públicos del servidor con `PUBLIC_SERVER_FETCH_INIT` (nunca `next.revalidate` para contenido editable); no `no-store` en bloque ni volver todo dinámico; claves públicas nuevas deben pasar `isPublicContentQueryKey` (agregar casos a `test:web-public-freshness`) y las de portal no; nunca recargar automáticamente ni usar `skipWaiting`; el scanner nunca se actualiza con `useReportScannerBusy` activo; no capturar `beforeinstallprompt` fuera del script de `<head>`; no cambiar el `id` del manifest (`/home`).

**Reglas V3.4-E2 a respetar:** un pin por `GastroProfile` (dos locales del mismo owner = dos pins); visible = `ACTIVE` + `publicEventId` + mismo tenant + coordenadas válidas; nunca geocodificar ni inventar coordenadas; no crear un segundo loader de Google (usar `useGoogleMaps`); el marcador es siempre el PNG oficial (no marcadores por defecto, emojis ni CSS); el payload del mapa no lleva datos privados; la visibilidad de descuentos pasa por `publicGastroDiscountsVisibleWhere`.

**Reglas V3.4-E1 a respetar:** no reintroducir un único `(discountId, email)`; deduplicar solo por `requestKey`; la ventana antiabuso es protección técnica, no cupo comercial; las solicitudes nunca crean `GastroDiscountValidation` ni importes; cortesías y Actividades conservan su unicidad por email.

---

## 1. Estado actual — V3.3

| Etapa | Estado |
|-------|--------|
| **Etapa 0 — Auditoría funcional/operativa** | ✅ Cerrada — `docs/audits/V3_3_FUNCTIONAL_OPERATIONS_DISCOVERY_AUDIT.md` |
| **Etapa 1 — UX pública / mobile** | ✅ Código implementado (9 slices) |
| **Etapa 1 — QA manual** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 2 — Perfil usuario / Avatar** | ✅ Código implementado (4 slices) |
| **Etapa 2 — QA manual** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 3 — Scanner V3** | ✅ Código implementado (5 slices + auth hardening) |
| **Etapa 3 — QA manual / migración DB** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 4 — Gastro Multi-local + Approval** | ✅ Código implementado (6 slices + pre-cierre hardening) |
| **Etapa 4 — QA manual / DB smoke** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 5 — Descuentos Gastro V3** | ✅ Código implementado (7 slices + hardening `c91c205`) |
| **Etapa 5 — QA manual / DB smoke** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 6 — QR Studio** | ✅ Código implementado (slices 6.0–6.7 + hardening `de4e07d`) |
| **Etapa 6 — QA manual / DB smoke** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 7 — Actividades + Cupones QR** | ✅ Código implementado (slices 7.0–7.7 + 7.9 + hardening `a494274`; 7.8 skip Studio) |
| **Etapa 7 — QA manual / DB smoke / Scanner DB** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 8 — Campañas Email / WhatsApp** | ✅ Código implementado (slices 8.0–8.7 + hardening `39a8a0b`) |
| **Etapa 8 — QA manual / DB smoke / Redis / SMTP live** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Etapa 9 — Liquidaciones, Transferencias y Canjes** | ✅ Código implementado (slices 9.0–9.8 + hardening `b920553`) |
| **Etapa 9 — QA manual / DB smoke / concurrency** | ⏳ Pendiente — acumulado cierre global V3.3 |
| **Expansión Gastro — Discovery** | ✅ `docs/audits/V3_3_GASTRO_EXPANSION_DISCOVERY_AUDIT.md` |
| **Expansión Gastro — G1–G7** | ✅ Código + cierre G7 (`V3_3_GASTRO_EXPANSION_CLOSING.md`) |
| **Expansión Gastro — G7.10 QA fixes** | ✅ Código `51708fd`…`7d83c75`, cierre `6edb60c` — **desplegado** (R0) — [`V3_3_G7_10_QA_FIXES_CLOSING.md`](../../audits/V3_3_G7_10_QA_FIXES_CLOSING.md) |
| **Expansión Gastro — G7.11 post-QA fixes** | ✅ Código `b82c4af`…`ecb7974` — **sin push/deploy** — [`V3_3_G7_11_POST_QA_FIXES_CLOSING.md`](../../audits/V3_3_G7_11_POST_QA_FIXES_CLOSING.md) |
| **Liquidaciones — G7.12 operación completa** | ✅ Código `3570ccc`…`87d912f` — **sin push/deploy, sin migrations** — [`V3_3_G7_12_SETTLEMENT_OPERATIONS_CLOSING.md`](../../audits/V3_3_G7_12_SETTLEMENT_OPERATIONS_CLOSING.md) |
| **G8.0 Cortesías — discovery** | ✅ Docs only — [`V3_3_G8_COURTESY_DISCOVERY.md`](../../audits/V3_3_G8_COURTESY_DISCOVERY.md); extender arquitectura existente, sin `CourtesyCoupon`; D1–D5 **aprobadas** (ver roadmap) |
| **G8.1 + G8.2 Cortesías — hardening/lifecycle** | ✅ Código `9c87348`, `d2143f7` — **sin push/deploy, sin migrations** — [`V3_3_G8_1_G8_2_COURTESY_HARDENING_CLOSING.md`](../../audits/V3_3_G8_1_G8_2_COURTESY_HARDENING_CLOSING.md). Cortesía sin master QR, inmutable, cancelar⇒claims; elegibilidad de settlement **sin cambios** (D1 en G8.11) |
| **G8.3 + G8.4 Cortesías — approval/agreement + entrega** | ✅ Local, **sin push/deploy, sin migrations** — [`V3_3_G8_3_G8_4_COURTESY_APPROVAL_DELIVERY_CLOSING.md`](../../audits/V3_3_G8_3_G8_4_COURTESY_APPROVAL_DELIVERY_CLOSING.md). Owner ⇒ `PENDING_REVIEW` + claims retenidos (ACTIVE + padre pendiente, inutilizables por backend); ADMIN aprueba en la cola de descuentos con agreement CURRENT; entrega idempotente por claim (`emailSentAt`) + endpoint de reintento; reject cancela claims. Legacy ACTIVE intacto. DB integration NO ejecutada |
| **G8.5–G8.8 Cortesías — scanner/shortCode/Studio/emails** | ✅ Local, **sin push/deploy, sin migrations** — commits `a8a3b78`, `5bf21d5`, `3a51c87`, `bd77fce` — [`V3_3_G8_5_G8_8_COURTESY_COUPON_EXPERIENCE_CLOSING.md`](../../audits/V3_3_G8_5_G8_8_COURTESY_COUPON_EXPERIENCE_CLOSING.md). Scanner indica "Cortesía" y beneficio real (sin `0%`); shortCode con retry `P2002`; Studio unificado (sin `0%`, fix de ruta `descuentos`); emails owner pendiente/aprobada/rechazada + acuerdo CURRENT (no persistido) + shortCode al destinatario; métricas separan retenidos/disponibles/entregados/usados/cancelados; owner puede cancelar su solicitud `PENDING`. DB integration NO ejecutada |
| **G8.9 + G8.10 Cortesías — portal Gastro + admin** | ✅ Local, **sin push/deploy, sin migrations** — commits `ffbded3`, `2682cf6` — [`V3_3_G8_9_G8_10_COURTESY_PORTAL_ADMIN_CLOSING.md`](../../audits/V3_3_G8_9_G8_10_COURTESY_PORTAL_ADMIN_CLOSING.md). Portal: listado por local (`?tipo=cortesias`) con estados humanos, métricas G8.8, audiencia congelada, solicitud "pendiente de aprobación", detalle, Studio con gate de lifecycle, empty states; owner no cancela cortesías creadas por ADMIN. Admin: cola con badge/contexto, review con requester + panel de acuerdo G5, acciones por lifecycle, métricas + filtro en listado, sin master QR, audit labels, summary/status scoped por local. DB integration NO ejecutada |
| **G8.11 Cortesías — accounting D1** | ✅ Local, **sin push/deploy, sin migrations** — commits `a2b8786`, `13c2992`, `c591f0a` — [`V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING.md`](../../audits/V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING.md). **Funded courtesy = operational usage, NOT billable usage; non-funded courtesy = billable.** Regla única `resolveGastroValidationSettlementEligibility`; exclusión backend; `BENEFIT_SETTLEMENT_VALIDATION_FUNDED_COURTESY`; ledger nunca acredita cortesía financiada; G6 `settlementBillability`; WARNING `FUNDED_COURTESY_ALLOCATED`. Reversa `DEBIT_COURTESY` **DEFERRED**. **DB integration PASS** (Postgres local Docker) |
| **G8.12 + G8.13 Cortesías — regresión y cierre** | ✅ **G8 COMPLETE** (local, sin push/deploy, sin migrations) — [`V3_3_G8_COURTESIES_CLOSING.md`](../../audits/V3_3_G8_COURTESIES_CLOSING.md) · [`V3_3_G8_RELEASE_READINESS.md`](../../audits/V3_3_G8_RELEASE_READINESS.md) · [`V3_3_G8_MANUAL_QA_CHECKLIST.md`](../../audits/V3_3_G8_MANUAL_QA_CHECKLIST.md). Regresión exit 0. DB integration **PARTIAL** (accounting A–H en Postgres; lifecycle/scanner/portal/emails solo Prisma falso). Builds PASS. Web `tsc` suelto PREEXISTING (`vitest`). QA manual pendiente |
| **G9 UX** | ✅ **COMPLETE** local, sin push/deploy — [`V3_3_G9_UX_CLOSING.md`](../../audits/V3_3_G9_UX_CLOSING.md) · discovery [`V3_3_G9_UX_DISCOVERY.md`](../../audits/V3_3_G9_UX_DISCOVERY.md). Compartir ficha (Web Share / WhatsApp / copiar, URL pública sin tenant), ficha pública reordenada, multi-local conserva `profileId`, chips de cards, empty states, scanner, anclas admin. Cero migrations. Web `tsc` suelto PREEXISTING (`vitest`) |
| **Producción** | Según el operador (2026-11-02): **desplegada con G7.11–G9** |
| **G10.0 Contratos / liquidaciones / pagos por descuento — discovery** | ✅ Docs only — [`V3_3_G10_DISCOUNT_COMMERCIAL_ACCOUNTING_DISCOVERY.md`](../../audits/V3_3_G10_DISCOUNT_COMMERCIAL_ACCOUNTING_DISCOVERY.md). Hoy: agreement **por `GastroProfile`**, approval gate por local, transfer CASH solo por settlement → pago por descuento **NOT EXACT**. Recomendado: Opción A (`gastroDiscountId` en `BenefitCommercialAgreement`, legacy profile rows solo históricas), settlement sigue partner+período, pago CASH exacto con `gastroDiscountId` en `BenefitSettlementTransfer` (P1), CANJE = allocate BARTER por validaciones del descuento (motor existente). **Migration: SÍ (única, aditiva) — no creada.** Backfill = script idempotente post-deploy. Decisiones D-G10-1…10 pendientes del operador |
| **G10.A Schema + agreements por descuento + backfill + pricing** | ✅ **Local**, sin push/deploy — commits `83d61ab`…`5996b0a` — [`V3_3_G10_A_DISCOUNT_AGREEMENTS_CLOSING.md`](../../audits/V3_3_G10_A_DISCOUNT_AGREEMENTS_CLOSING.md). D-G10-1…10 cerradas. A0 preflight prod PASS WITH WARNINGS. Migration `20261102120000_benefit_agreement_discount_scope` (aditiva) aplicada **solo en local** (112 en el repo; producción sigue en 111). Alcance derivado `DISCOUNT`/`PROFILE_LEGACY` (read-only)/`OPERATOR`; pricing por descuento; missing aislado (close bloquea); backfill `benefit-agreements:backfill-discount-scope` idempotente. **Gaps transitorios → G10.B:** UI de contrato del local da 400; gates de approval aún sobre legacy. **No desplegar G10.A sin G10.B** |
| **G10.B Approval + UI de contrato por descuento** | ✅ **Local**, sin push/deploy, **sin migrations nuevas** — commits `af110bb`…(B5) — [`V3_3_G10_B_DISCOUNT_AGREEMENT_APPROVAL_UI_CLOSING.md`](../../audits/V3_3_G10_B_DISCOUNT_AGREEMENT_APPROVAL_UI_CLOSING.md). Todo camino a ACTIVE (approve, approveCourtesy, on-behalf, cortesía ADMIN, reactivación, `sendQrEmail`) exige el contrato CURRENT **del descuento** (`GastroDiscountAgreementGateService`); financiada sin contrato (D-G10-3); on-behalf / cortesía ADMIN no financiada crean descuento + contrato atómicamente (D-G10-4). UI: sección "Contrato comercial" en el detalle del descuento; `/admin/liquidaciones/acuerdos` por descuento con legacy read-only; panel G5 del local eliminado. **G10.A + G10.B form an atomic release unit** |
| **G10.C Resumen económico por descuento** | ✅ **Local**, sin push/deploy, **sin migrations nuevas** — commits `41539e4`…(C5) — [`V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING.md`](../../audits/V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING.md). `GastroDiscountEconomicSummaryService` único (ADMIN completo / GASTRO redactado por schema). Endpoints `GET /admin/gastronomicos/:profileId/descuentos/:discountId/economic-summary` y `GET /gastro/discounts/:id/economic-summary`. CASH generado/pagado EXACT; pendiente `SETTLEMENT_LEVEL` con transfers sin descuento (nunca prorratea); CANJE base + crédito del ledger; legacy `PARTNER_LEVEL_LEGACY`. UI "Métricas económicas" (reemplaza G6) + portal "Contrato y liquidaciones". DB integration PASS (A–I). **G10.A + G10.B + G10.C todavía NO desplegados** |
| **G10.D Pagos exactos CASH / CANJE por descuento** | ✅ **Local**, sin push/deploy, **sin migrations nuevas** — commits `1553f26`…(D5) — [`V3_3_G10_D_EXACT_DISCOUNT_PAYMENTS_CLOSING.md`](../../audits/V3_3_G10_D_EXACT_DISCOUNT_PAYMENTS_CLOSING.md). CASH = allocation CASH (deuda) + transfer atribuida (`gastroDiscountId` obligatorio en GASTRO; ACTIVITY sin cambios). Guards descuento + settlement en Serializable + `FOR UPDATE` con retry (concurrencia: una PASS, una sobrepago). CANJE = allocation BARTER (sin "pago CANJE"). `allocate` aislado por `gastroDiscountId`; lista `…/descuentos/:discountId/pending-validations`. UI "Liquidar validaciones" + "Registrar pago" / "Revertir pago" (modal). Liquidación: EXACT vs legacy SETTLEMENT_LEVEL. Integridad `DISCOUNT_CASH_OVERPAYMENT` / `TRANSFER_DISCOUNT_SCOPE_MISMATCH`. DB integration PASS. **Release recomendado A+B+C+D juntos; NO desplegado** |
| **G10.E Release readiness + regresión + ensayo + runbook** | ✅ **G10 COMPLETE** (local, sin push/deploy, sin migrations nuevas) — commits `307b1af`, `af6c010`, `ab92be7`, `89ccd38` + cierre — [`V3_3_G10_CLOSING.md`](../../audits/V3_3_G10_CLOSING.md). E1: CLI `benefit-settlements:audit-integrity` corregida (estaba rota) y con todos los chequeos G10; audit de liquidación con atribución. E2: 102 suites, 97 PASS, 0 regresiones G10 ([regresión](../../audits/V3_3_G10_E2_REGRESSION.md)). E3: ensayo pre-G10 → `migrate deploy` → backfill dry/confirm/dry → integridad, PASS ([ensayo](../../audits/V3_3_G10_E3_DB_REHEARSAL.md)). E4: [readiness](../../audits/V3_3_G10_RELEASE_READINESS.md) + [runbook de producción](../../runbooks/V3_3_G10_PRODUCTION_DEPLOY.md). E5: [checklist QA](../../audits/V3_3_G10_MANUAL_QA_CHECKLIST.md). **Unidad única A+B+C+D, no desplegar parcial** |

| **G11.1 + G11.2 Visual / UX post-G10** | ✅ **G11 COMPLETE** (local, sin push/deploy, **sin migrations, sin cambios de API**) — commits `9ce5899`…`fda6bb8` (G11.1) y `64655f5`…`de8a7c7` + cierre (G11.2) — [`V3_3_G11_VISUAL_UX_CLOSING.md`](../../audits/V3_3_G11_VISUAL_UX_CLOSING.md). G11.1: flechas carrusel descuentos, sin `0%`, swipe en galerías (`ImageGalleryLightbox`), iconos de valoración nuevos, shortCode bajo el QR web. G11.2: `PublicShareButton` bajo el título en modal minimizado y todas las fichas (URL canónica sin `tenantId`), «Valorar» desplegable, portadas oficiales Eventos/Actividades/Rentals, scanners gastro agrupados por local. Builds PASS. QA manual pendiente (checklist en el cierre) |
| **Producción (operador, 2026-11-02)** | **G10 + G11.1 + G11.2 cerrados y desplegados** |
| **G12.1 QR loading UX + ficha mobile + denunciar + vistas por local** | ✅ **COMPLETE** y **desplegado** (deploy G12) — commits `f004f47` (A), `8e58196` (B), `dff5c4a` (C), `797299f` (D) + cierre — [`V3_3_G12_1_UX_REVIEWS_METRICS_CLOSING.md`](../../audits/V3_3_G12_1_UX_REVIEWS_METRICS_CLOSING.md). A: `QrPreparingOverlay` (cara girando, «Creando tu QR…» / «Preparando el envío…», `role=status`) en claims, cortesías, envío admin y Studio. B: modales públicos arrancan bajo navbar + safe area en mobile (`public-modal-viewport` / `public-modal-panel`, `--public-navbar-height`). C: «Denunciar» valoración gastro por local reutilizando `ReviewDisputeRequest` + `/admin/review-disputes` — **migration aditiva `20261102150000_review_dispute_gastro_scope`** (aprobada; `producerProfileId` nullable + `gastroProfileId` + CHECK un solo owner), aplicada en producción en el deploy G12. D: `viewCount` (`GastroProfileView`) por local en `/gastro/local`. 33 suites + 4 builds PASS |
| **G12.2 Eventos publicitarios de locales gastro** | ✅ **COMPLETE** y **desplegado** (deploy G12) — commits `272646a` (A), `bbc642a` (B), `8ac7571` (C), `b1ba75e` (D) + cierre — [`V3_3_G12_2_GASTRO_PROMOTIONAL_EVENTS_CLOSING.md`](../../audits/V3_3_G12_2_GASTRO_PROMOTIONAL_EVENTS_CLOSING.md). Reutiliza `Event` (sin `GastroEvent`): `gastroProfileId` nullable (FK RESTRICT, CHECK productora XOR local) — **migration aditiva `20261102170000_event_gastro_promo_owner`**, aplicada en producción en el deploy G12. `category: 'event'`, publicidad sin ticketera; DRAFT → PENDING → ADMIN aprueba/rechaza (`/admin/events/:id/approve|reject`). Portal `/gastro/contenido` pestaña Eventos; discovery/búsqueda/detalle con organizador = local; bloque Eventos en la ficha del local; admin con Origen/filtro/moderación. 36 suites + DB + HTTP 21/21 + 4 builds PASS. **Ojo:** `event` sigue «comingSoon» (solo roles preview ven el catálogo) |
| **G12.3 Ficha pública mobile bajo navbar** | ✅ **Desplegado** (deploy G12, rama en `878a205`) — `9cfd88b`. Hero con min-height (`lib/ui/publicHeroLayout.ts`) en lugar de alto fijo + `overflow-hidden`; el contenido ya no queda cortado bajo la navbar |
| **G12.4 Selector moderno de ubicación para eventos** | ✅ **COMPLETE** y **desplegado** (deploy G12, rama en `878a205`), **sin migrations** — commits `92364ee` (A), `ad27d4c` (B), `6b1ed19` (C), `1f71cc6` (D) + cierre — [`V3_3_G12_4_EVENT_LOCATION_PICKER_CLOSING.md`](../../audits/V3_3_G12_4_EVENT_LOCATION_PICKER_CLOSING.md). Un solo sistema: `EventLocationFields` (Georef + `/geo/resolve-address` + pin). Validación por campo compartida (`validateLocationFields`). Evento gastro: «Usar ubicación del local» (default, sin mapa) / «Usar otra ubicación» (selector moderno, pin propio; `useLocalLocation` en el payload, `usesLocalLocation` en la respuesta); cambiar de modo descarta el otro. Productora new / edit: reglas modernas + errores inline; legacy sin ubicación abre y guarda (sin backfill). 18 suites + DB + HTTP 10/10 + QA mobile 320–430 + 4 builds PASS |

**Checklist V3.3:** `docs/dev/Yo_Te_Invito_Checklist_V3_3_Funcional_Operativa.md`

**Próximo paso V3.3 (G10):** cuando el operador lo indique, push de la rama y deploy de **G10.A+B+C+D juntos** siguiendo exactamente [`docs/runbooks/V3_3_G10_PRODUCTION_DEPLOY.md`](../../runbooks/V3_3_G10_PRODUCTION_DEPLOY.md) (backup GCS, `shared` build antes de la API, `migrate deploy`, restart, backfill dry-run → comparar con A0 → `--confirm` → dry-run 0, integridad, smoke) y después el QA manual de [`V3_3_G10_MANUAL_QA_CHECKLIST.md`](../../audits/V3_3_G10_MANUAL_QA_CHECKLIST.md). G7.11–G9 ya están en producción.

**Histórico (G7.11–G9, ya desplegado):** push/deploy acumulado de G7.11 + G7.12 + G8 + G9 (cero migrations nuevas; orden en el cierre G8 §8, comandos solo del runbook) y después el QA manual ([`V3_3_G8_MANUAL_QA_CHECKLIST.md`](../../audits/V3_3_G8_MANUAL_QA_CHECKLIST.md) + checklists G7.11/G7.12 + recorrido UX de [`V3_3_G9_UX_CLOSING.md`](../../audits/V3_3_G9_UX_CLOSING.md)). **G8 COMPLETE** y **G9 COMPLETE** en código. Producción congelada: no push/deploy hasta esa instrucción. QA 4 (rails secundarios) pendiente por datos. QA manual Etapas 1–9 sigue acumulada.

**Deploy:** la clave SSH del VPS tiene passphrase; si el ssh-agent no la tiene cargada, el deploy lo ejecuta el operador siguiendo `docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md`.

**Modelo canónico G2:** subcategorías = `EventSubcategory` (+ `subcategoryId` legacy/primary); tags = `ContentTag`/`EventTag` en el `publicEvent` del `GastroProfile`. Local activo = `GastroActiveLocation` / `?profileId=` (G1.3). Suite: `pnpm --filter api run test:gastro-taxonomy-compat`.

**Modelo canónico G3:** `GastroContent` por `gastroProfileId` con `galleryUrls` Json (patrón local) + `imageUrl` legacy/cover; público solo `PUBLISHED`; archive = `INACTIVE`. Migration: `20261022120000_gastro_content_gallery_urls` (aplicada en producción). Tests: `test:gastro-content-gallery`, `test:gastro-content-profile-scope`, `test:gastro-content-lifecycle`.

---

## 2. Stack

| Capa | Tecnología |
|------|------------|
| Monorepo | pnpm + Nx |
| Web | Next.js 15 App Router, React, Tailwind, TanStack Query, NextAuth |
| API | NestJS, Prisma, PostgreSQL, Zod, BullMQ + Redis (emails) |
| Shared | `packages/shared` — schemas, enums, helpers |
| Scanner | PWA `apps/scanner` — **Yo Te Invito Scanner** |
| Auth | JWT + NextAuth; dev: `X-Dev-User-Id` |

---

## 3. Arquitectura

```txt
User → Next.js → ApiRepository → NestJS Controller → Service → Prisma → PostgreSQL
```

- **No** fetch directo desde componentes — usar repositories.
- Controllers: HTTP + Zod. Services: lógica. Prisma: persistencia.
- Tenant default público: `tenant-demo`.

---

## 4. Producción

| Componente | Detalle |
|------------|---------|
| VPS | Ubuntu DonWeb — SSH `deploy@…:5230` (`ssh yoteinvito`) |
| Procesos | systemd: `yti-web` (:3000), `yti-api` (:3001), `yti-scanner` (:3002) |
| Dominios | `yoteinvito.club`, `api.yoteinvito.club`, `scanner.yoteinvito.club` |

**Migraciones:** solo `npx prisma migrate deploy` en producción. **V3.4-E1 agrega la 115** (`20261128120000_gastro_claim_unlimited_requests`, relajante: quita un único; sin backfill; rollback de schema = forward-fix), aplicada solo en local — **única migración pendiente en producción**. **G12.1 agrega la 113** (`20261102150000_review_dispute_gastro_scope`) y **G12.2 la 114** (`20261102170000_event_gastro_promo_owner`), ambas aditivas, sin backfill; **aplicadas en producción en el deploy G12** (producción en 114). **Nota local:** el Postgres local registra `20260324103000_referrer_self_onboarding_fields`, que no existe en el repositorio (histórica, preexistente); no resolver automáticamente — `migrate status` local la muestra como aplicada y ausente. El repo tenía **112** desde G10.A (`20261102120000_benefit_agreement_discount_scope`, aplicada solo en local; producción en 111 hasta el deploy G10.A+B+C+D). G10.B, G10.C y G10.D no agregan migrations. Producción (deploy G7.10, 2026-10-22) ya reportó 111 encontradas y ninguna pendiente. Local (G8.12, Docker `yo-te-invito-postgres`, `localhost:5433`): `prisma migrate status` → 111 encontradas, schema up to date. **G7.11–G8.13 agregan cero migrations.** Las de Etapa 3–9 y G3/G4 forman parte de esas 111 (ya no están “sin aplicar” en el Postgres local).

Runbook: `docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md`.

---

## 5. V3.3 Etapa 9 — commits principales

```txt
a57df1e docs(v3.3): audit benefit settlements architecture
b2d975b feat(v3.3): add benefit commercial agreements
f6d1099 feat(v3.3): add benefit settlement domain
2d8b83a feat(v3.3): add benefit settlement cash transfers
9bf83aa feat(v3.3): add courtesy credit ledger
4d33c31 feat(v3.3): add gastro courtesy credit funding
584c590 feat(v3.3): add benefit settlement admin ui
25548ab feat(v3.3): add benefit settlement audit reporting
b920553 fix(v3.3): harden benefit settlement accounting
```

(+ commit documental de contextos: `docs(v3.3): close benefit settlements context`)

---

## 6. Decisiones importantes (V3.3 Etapa 9 — Liquidaciones)

| Tema | Regla |
|------|--------|
| **Modelo** | Uso validado → acuerdo histórico → settlement mensual → CASH / BARTER. **No** pasarela, **no** API bancaria, **no** facturación fiscal. |
| **CASH ≠ BARTER** | Magnitudes separadas en UI/API/reporting. Nunca sumar cash received + crédito comercial como “cobrado”. |
| **Money** | Prisma `BigInt` cents; API `string`; backend `bigint`; `barterMultiplier` `Decimal`; half-up. Tests > Int32 (`3000000000` cents). |
| **Agreements** | Históricos inmutables; cambio tarifa = cerrar + crear nuevo; snapshot en allocation. |
| **Validation única** | `@@unique([validationSource, validationId])`; conflicto → rechazado (CASH+BARTER o settlements distintos). |
| **Logical validation ref** | Sin FK Prisma; hardening deep delete + integrity orphan/partner mismatch. |
| **CLOSED ≠ PAID** | `settlement.status=CLOSED` congela usages; transfers CASH siguen; `cashCollectionStatus` independiente. |
| **Ledger** | Append-only; balance = `SUM(entries)`; BARTER → `CREDIT_FROM_SETTLEMENT` exactly once (`sourceAllocationId @unique`). |
| **Gastro funding** | ADMIN only; `1 funded campaign → 1 DEBIT_COURTESY`; GASTRO_OWNER cortesía histórica sin debit. **G8.11 (D1):** validations de cortesía financiada = uso operativo, **no** facturable (sin allocation, sin CASH/BARTER, sin crédito nuevo); no financiada = facturable. |
| **Activity** | Agreement/settlement/CASH/BARTER/crédito visible; **consumo cortesía diferido**. |
| **Proof storage** | `proofUrl` preparado; upload **diferido** (GCS público no apto para comprobantes). |

Doc: `V3_3_STAGE_9_SETTLEMENTS_AUDIT.md`, `V3_3_STAGE_9_SETTLEMENTS_CLOSING.md`.

---

## 7. V3.3 Etapa 8 — commits principales

```txt
9b4b7b5 docs(v3.3): audit campaign communications architecture
1858ec6 feat(v3.3): add marketing communication preferences
6bb50b4 feat(v3.3): add admin campaign domain
cb2d206 feat(v3.3): deliver admin email campaigns
7478074 feat(v3.3): add admin campaign management ui
d29b6bd feat(v3.3): prepare campaign whatsapp channel
96991c1 feat(v3.3): add admin expired benefits digest
e39bef4 docs(v3.3): close admin campaigns stage
39a8a0b fix(v3.3): harden campaign delivery lifecycle
```

(+ commit documental de contextos: `docs(v3.3): close admin campaigns context`)

---

## 8. Decisiones importantes (V3.3 Etapa 8 — Campañas)

| Tema | Regla |
|------|--------|
| **Transactional ≠ marketing** | `EmailQueueService` / `emails` + `UserNotificationsService` ≠ campañas. `NotificationDeliveryLog` no es tabla de campañas. |
| **Consent** | `UserMarketingPreference`; sin fila → no elegible; usuarios existentes **no** opt-in por defecto; sin backfill. |
| **Unsubscribe** | Token 64 hex scope EMAIL; `GET` read-only (`previewUnsubscribeByToken`); `POST` mutación idempotente; `/baja-promos?token=...`. |
| **Email campaigns** | Cola `campaign-emails` separada; worker revalida antes de enviar; `emailOptIn=false` bloquea marketing, **no** verification/claim QR/transaccionales. |
| **Cancel** | `cancelRequestedAt` revalidado en worker → `SKIPPED`/`CANCELLED_BY_ADMIN`; jobs encolados no se eliminan físicamente. |
| **Completion** | `refreshCampaign` → `finalizeCampaignStatus` → `COMPLETED`/`PARTIAL`/`FAILED`/`CANCELLED`. |
| **WhatsApp** | **NOT CONFIGURED** — provider-ready; `canSendWhatsAppCampaign()` → false; canal visible en Admin, send disabled. |
| **Digest vencidos** | Operativo (≠ marketing); cron **08:20 AR** (`EXPIRED_BENEFITS_DIGEST_TIMEZONE`); idempotencia diaria AR; flag `ADMIN_EXPIRED_BENEFITS_DIGEST_CRON_ENABLED`. |
| **Audit** | `CAMPAIGN_SEND_REQUESTED` sí; `CAMPAIGN_COMPLETED` desde worker **diferido** (requiere actorId real). |

Doc: `V3_3_STAGE_8_CAMPAIGNS_AUDIT.md`, `V3_3_STAGE_8_CAMPAIGNS_CLOSING.md`.

---

## 9. V3.3 Etapa 7 — commits principales

```txt
01aa1a8 docs(v3.3): audit activity coupons architecture
beaf71d refactor(v3.3): extract reusable coupon primitives
8331c77 feat(v3.3): add activity coupon domain
2c9a30f feat(v3.3): add activity coupon management
0529749 feat(v3.3): add activity coupon claims
ddcf7df feat(v3.3): validate activity coupons in scanner
ab56505 feat(v3.3): add activity coupon public ux
2e704cf feat(v3.3): add activity coupon metrics and notifications
fad396b docs(v3.3): close activity coupons stage
a494274 fix(v3.3): harden activity coupon scanner scope
```

Slice **7.8 skip deliberado** — custom Activity QR Studio diferido (no commit vacío).

(+ commit documental de contextos: `docs(v3.3): close activity coupons context`)

---

## 10. Decisiones importantes (V3.3 Etapa 7 — Actividades + Cupones)

| Tema | Regla |
|------|--------|
| **Dominio** | `GastroDiscount` ≠ `ActivityCoupon`. No existe `GenericCoupon`. |
| **Copy vs técnico** | Público **Actividades**; `Event.category = excursion`; rutas `/excursiones/*`. Sin migrar `excursion → activity`. |
| **Owner V1** | `ExcursionOperator` + `Event(excursion)`. Gestión de cupones **ADMIN only**. Sin portal operador / memberships. |
| **Lifecycle V1** | Admin create → `ACTIVE` + edit in-place (`ADMIN` = creador y moderador). `PENDING_REVIEW` / `pendingUpdate` reservados a futuro self-service. |
| **Claim** | 1 por `(couponId, email)`; duplicate ACTIVE reutiliza; USED/EXPIRED no re-emite. Sin QR maestro en el cupón. |
| **QR** | `yti:activity-coupon:v1:<couponId>:<token>` (≠ gastro, ≠ ticket). |
| **Short code** | Display `XXX-XXX`; lookup **solo** `ActivityCouponClaim` (nunca gastro+activity first-match). |
| **Scanner** | `parentProfileType = EXCURSION_OPERATOR`, `parentProfileId = ExcursionOperator.id`. **Operator-wide V1** (no Event / occurrence). Helper `canScannerAccessActivityCoupon`. |
| **Occurrence** | **No** FK a `EventOccurrence`. Scope = Event completo. |
| **Studio** | Fallback `ActivityCouponQrCard`. Custom Studio **diferido**. |
| **Notificaciones operador** | Diferidas (no hay membership operador). Claim: EMAIL `ACTIVITY_COUPON_QR` + IN_APP `ACTIVITY_COUPON_CLAIMED`. |

Doc: `V3_3_STAGE_7_ACTIVITY_COUPONS_AUDIT.md`, `V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING.md`.

---

## 9. V3.3 Etapa 6 — commits principales

```txt
4f3b07f docs(v3.3): audit gastro qr studio architecture
c228827 refactor(v3.3): extract reusable visual template primitives
19bc163 feat(v3.3): add gastro discount visual templates
214e4d9 feat(v3.3): render gastro discount qr templates
409da5e feat(v3.3): add gastro discount qr studio
47a9357 feat(v3.3): use discount templates in qr claims
feb6d1b feat(v3.3): add qr studio presets and admin preview
b3a0905 docs(v3.3): close gastro qr studio stage
de4e07d fix(v3.3): harden gastro qr studio canonical content
```

(+ commit documental de contextos: `docs(v3.3): close gastro qr studio context`)

---

## 10. Decisiones importantes (V3.3 Etapa 6 — QR Studio)

| Tema | Regla |
|------|--------|
| **Modelo** | `GastroDiscount` → 0..1 `GastroDiscountTemplate`. **No** se reutilizó Prisma `TicketTemplate` (tickets/productora + data URLs). |
| **Primitives** | Rects 0–1, capas, QR zone, drag/inspector, `TicketQrImage`, print browser — extraídos a shared; `TicketStudioClient` **no tocado**. |
| **Presentación ≠ seguridad** | Template no controla payload, `qrToken`, `discountId`, `claimId`, valor de `shortCode`, `tenantId`, `gastroProfileId`, `status`, `pendingUpdate`. |
| **Canónicos visibles** | Custom template exige QR zone + `discountValue` + `shortCode` + `discountTitle` DYNAMIC visibles (min w/h/font/opacity; sin rotation; no tapados). |
| **discountValue** | Solo `formatDiscountVisualBenefit(GastroDiscount.type, value)`. Compile borra `content` de DYNAMIC. |
| **shortCode** | Studio placeholder `ABC-123`; claim real = `GastroDiscountClaim.shortCode`. |
| **Fallback** | Sin template / inválido / mapping fail / React error → `GastroDiscountQrCard`. |
| **Presets** | Clásico, Minimal, Premium, Promoción — JSON constantes; aplicar = snapshot editable. |
| **Ownership** | `discountId` → `gastroProfileId` → `assertCanOperateProfile`. `?profileId=` no autoriza. |
| **GCS** | `POST /uploads/public-image` scope `gastro`, `entityId` = `GastroProfile.id`, purposes `gallery`/`logo`, HTTPS. |
| **Admin** | Preview en UI; PUT/DELETE admin por API. Editor Admin completo **no** implementado (deuda, no crítica). |

Doc: `V3_3_STAGE_6_QR_STUDIO_AUDIT.md`, `V3_3_STAGE_6_QR_STUDIO_CLOSING.md`.

---

## 11. V3.3 Etapa 5 — commits principales

```txt
a757c76 docs(v3.3): audit gastro discounts v3 lifecycle
cb1dbaf feat(v3.3): add gastro discount pending edits
a2f308d feat(v3.3): moderate gastro discount edits
46b7773 feat(v3.3): add gastro discount history and archive
7a4b087 feat(v3.3): allow admin gastro discount creation
a18d298 feat(v3.3): add gastro lifecycle notifications
eb344e1 feat(v3.3): refine gastro discount lifecycle ux
692f454 docs(v3.3): close gastro discounts stage
c91c205 fix(v3.3): harden gastro discount reapproval lifecycle
```

(+ commit documental de contextos: `docs(v3.3): close gastro discounts stage context`)

---

## 12. Decisiones importantes (V3.3 Etapa 5 — Descuentos Gastro V3)

| Tema | Regla |
|------|--------|
| **Publicado + pendingUpdate** | `ACTIVE`/`APPROVED` publicado + JSON `pendingUpdate` opcional. No existe `GastroDiscountVersion`. |
| **Edición material** | No cambia el publicado. Flujo: gastro edita → pending → admin revisa. |
| **Campos materiales** | `title`, `summary`, `detail`, `imageUrls`, **`type`**, **`value`**, `validityMode`, `validWeekday`, `validFrom`, `validTo`, `discountDate` (`c91c205`) |
| **Allowlist** | Pending nunca toca `id`, `tenantId`, `gastroProfileId`, `status`, `qrToken`, `createdAt`, origin/creator, claims, validations |
| **Approve** | Allowlist server-side → promoción transaccional → pending cleared → audit + notificación |
| **Reject** | Pending cleared; publicado intacto; audit + notificación |
| **Claims / QR / scanner** | Mismo `discountId`, claims, tokens, QR, shortCode, validations, metrics. Scanner sigue `ACTIVE`\|`APPROVED`. |
| **Archive soft** | `archivedAt`; no borrado físico. Conserva claims/validations/metrics/audit. |
| **Expiry cron** | `GastroDiscountExpiryService`; flag `GASTRO_DISCOUNT_EXPIRY_CRON_ENABLED` ON salvo `"false"` |
| **Origin** | Gastro create → `PENDING_REVIEW` + `GASTRO`; admin create → `ACTIVE` + `ADMIN` |
| **Admin create** | `POST /admin/gastronomicos/:profileId/descuentos` — perfil concreto, nunca “primer local” |
| **Notificaciones** | Kinds descuento + perfil Gastro; create/edit vía `referenceKey` `:create`/`:edit` |
| **Digest admin expired** | Diferido **Etapa 8** (no bug de Etapa 5) |

Doc: `V3_3_STAGE_5_GASTRO_DISCOUNTS_AUDIT.md`, `V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING.md`.

---

## 13. V3.3 Etapa 4 — commits principales

```txt
612fd2d docs(v3.3): design gastro multi-local architecture
f582517 feat(v3.3): support multiple gastro locations per account
3d7481d feat(v3.3): add multi-location gastro portal
d037b4c feat(v3.3): add gastro location approval workflow
4135e41 refactor(v3.3): scope gastro operations by location
6b0a96b docs(v3.3): close gastro multi-location stage
ea79aa6 fix(v3.3): harden gastro multi-location ownership
```

(+ commit documental de contextos tras este handoff)

---

## 14. Decisiones importantes (V3.3 Etapa 4 — Gastro Multi-local)

| Tema | Regla |
|------|-------|
| **Unidad operativa** | `GastroProfile` = propuesta/local público independiente (estado, publicación, ubicación, contactos, scanners, descuentos propios) |
| **Sin GastroOrganization** | No se introduce entidad organización ni ubicación física compartida — N memberships ya soportado |
| **N perfiles por cuenta** | `User` → N `UserGastroMembership` → N `GastroProfile` |
| **Approval** | Nuevo perfil (registro o local adicional) → `PENDING`; admin approve → `ACTIVE` + sync público; reject → `REJECTED` |
| **Portal con PENDING** | Usuario puede autenticarse y editar perfil PENDING; discovery/operación pública requiere ACTIVE |
| **Copy/snapshot** | `copyFromProfileId` prefill ubicación+contactos; **no** vincula permanentemente; imágenes/galería **no** se copian |
| **Ownership** | `GastroOwnershipService` — listar, assert, resolve create; tenant/membership server-side |
| **`?profileId=`** | Contexto de navegación portal (listado, crear, dashboard, scanners); **no** fuente de autorización |
| **Descuentos resource** | `discountId` → `GastroDiscount.gastroProfileId` → `assertCanOperateProfile` (hardening `ea79aa6`) |
| **Create discount** | 1 ACTIVE → auto-select; N ACTIVE → `profileId` obligatorio |
| **Scanner scope** | `ScannerAccount.parentProfileId` → `GastroProfile`; picker en portal si N perfiles |
| **Notificaciones approval** | Cerrado en **Etapa 5 (A9)** — `GASTRO_PROFILE_APPROVED_BY_ADMIN` / `REJECTED_BY_ADMIN` |
| **Nullable email** | `user-contact.util.ts`; display sin fake email; `requireUserEmail` donde obligatorio; skip delivery si null |

Doc: `V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE.md`, `V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING.md`.

---

## 15. V3.3 Etapa 3 — Scanner (referencia)

| Tema | Regla |
|------|-------|
| **Auth Scanner nuevo** | `User.username` global unique + password; `email: null` |
| **Bypass verification** | Solo `Role.SCANNER` (`198fc38`) |

Doc: `V3_3_STAGE_3_SCANNER_V3_CLOSING.md`.

---

## 16. V3.3 Etapa 2 — Avatar (referencia)

Doc: `V3_3_STAGE_2_USER_AVATAR_CLOSING.md`.

---

## 17. V3.3 Etapa 1 — UX pública (referencia)

Doc: `V3_3_STAGE_1_PUBLIC_MOBILE_CLOSING.md`.

---

## 18. V3.2 — estado previo (sin cerrar QA)

Código slices 0–11 cerrado. Hotfixes 2026-08: `15f2776`, `b8dc571`, `ff6f8e0`, `920c5d7`.

**Pendiente V3.2:** deploy VPS + QA prod. **No sustituido por V3.3.**

---

## 19. Pendientes priorizados

1. **QA manual / integración global V3.3** — Etapas 1–9 acumuladas (incl. liquidaciones: agreements, CASH/BARTER, transfers, ledger, funding, reporting, integrity).
2. **Migración deploy + smoke DB** — `prisma migrate deploy` (acumula Etapa 3–9 incl. `20260901120000`…`20260901200000`). **NO EJECUTADO** — P1001 `localhost:5433`.
3. **Redis integration** — worker `campaign-emails` end-to-end **NO EJECUTADO**.
4. **Scanner DB integration** — `test:gastro-discount-scan` **PASS** contra PostgreSQL + HTTP desde G10.E2 (API con `DEV_AUTH_ENABLED=true`, `API_URL`; fixture corregido). Activity vs PostgreSQL sigue **NO EJECUTADO**; `test:activity-coupon-scan` PASS = dispatch/unit. `test:door-scan` (tickets) sigue con fixture sin `ScannerAccount`.
5. **SMTP live smoke** — campaña masiva real **NO EJECUTADO** (a propósito).
6. **QA prod V3.2** — cache, roles, auth resend, horarios.
7. Deploy VPS si commits V3.2/V3.3 no están en prod.
8. Deuda producto: custom QR Studio Activity, operator self-service, `CAMPAIGN_COMPLETED` audit, WhatsApp provider adapter, Admin test-send, custom campaign image GCS.

Detalle: `CONTEXT_PENDIENTES.md`.

---

## 20. Comandos de validación

```bash
pnpm --filter shared run build
pnpm --filter api run build
pnpm --filter scanner run build
pnpm --filter web run build
pnpm --filter api exec prisma validate
pnpm --filter api run test:marketing-preferences
pnpm --filter api run test:admin-campaign-domain
pnpm --filter api run test:admin-campaign-delivery
pnpm --filter api run test:admin-expired-benefits-digest
pnpm --filter api run test:benefit-commercial-agreements
pnpm --filter api run test:benefit-settlement-domain
pnpm --filter api run test:benefit-settlement-transfers
pnpm --filter api run test:courtesy-credit-ledger
pnpm --filter api run test:gastro-courtesy-credit-funding
pnpm --filter api run test:benefit-settlement-reporting
pnpm --filter api run test:benefit-settlement-hardening
pnpm --filter api run test:benefit-settlement-admin-ui
pnpm --filter api run test:activity-coupon-domain
pnpm --filter api run test:activity-coupon-ownership
pnpm --filter api run test:activity-coupon-claim
pnpm --filter api run test:activity-coupon-qr
pnpm --filter api run test:activity-coupon-metrics
pnpm --filter api run test:activity-coupon-scan
pnpm --filter api run test:gastro-discount-expiry
pnpm --filter api run test:gastro-discount-qr
pnpm --filter api run test:gastro-discount-pending-edit
pnpm --filter api run test:gastro-discount-edit-moderation
pnpm --filter api run test:gastro-discount-archive
pnpm --filter api run test:gastro-discount-origin
pnpm --filter api run test:gastro-lifecycle-notifications
pnpm --filter api run test:gastro-multi-local
pnpm --filter api run test:ticket-template-schema
pnpm --filter api run test:discount-visual-template
pnpm --filter api run test:gastro-discount-visual-persist
pnpm --filter api run test:discount-visual-render
pnpm --filter api run test:scanner-manual-short-code
pnpm --filter api run test:gastro-courtesy-portal
pnpm --filter api run test:admin-gastro-courtesy
pnpm --filter api run test:gastro-courtesy-accounting   # incluye escenarios en PostgreSQL real (NOT RUN si no hay DB)
pnpm --filter api run test:gastro-unlimited-claims       # V3.4-E1
pnpm --filter api run test:v34-gastro-unlimited-claims-db   # V3.4-E1, PostgreSQL real
pnpm --filter api run test:web-gastro-another-qr         # V3.4-E1
pnpm --filter api run test:v34-e32-auth-unit             # V3.4-E3.2 unit rotación/replay/legacy
pnpm --filter api run test:web-e32-auth-refresh          # V3.4-E3.2 web NextAuth + scanner offline/CSRF
pnpm --filter api run test:v34-e32-auth-http             # V3.4-E3.2 multi-instancia HTTP + PostgreSQL
```

`test:activity-coupon-scan` PASS = dispatch/unit scope, **≠** DB integration.  
`test:gastro-discount-scan` — smoke HTTP: requiere la API levantada con `DEV_AUTH_ENABLED=true` (`API_URL=http://localhost:<port>`); PASS en G10.E2 (VALID / ALREADY_USED / INVALID / INACTIVE).  
`pnpm --filter api run benefit-settlements:audit-integrity` — integridad read-only de todos los tenants (exit 2 si hay ERROR).

---

## 21. Próximo paso recomendado

- **V3.4 Hotfix E3.1 (locales gastro ausentes):** completo local (`1c958df`…`b399e3c` + docs), sin migración, deploy **solo web** cuando el operador lo indique. Antes: confirmar en DevTools de producción `/public/events` → 401 `Invalid or expired token` (workaround inmediato: cerrar sesión e iniciar de nuevo). Después: con sesión vieja aparece una vez «Tu sesión venció…»; al reingresar, `/categoria/gastro` muestra locales y descuentos. Consulta read-only de drift en [`V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md`](../../audits/V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md) §8.
- **V3.4 E1 + E2 + E3 (deploy conjunto):** completos local (`8a0ab42`…`9eb9f54`). Cuando el operador lo indique: deploy con `shared` build antes de la API, **`npx prisma migrate deploy`** (solo la 115 debe figurar pendiente; STOP si `migrate status` muestra otra), limpieza única de `apps/web/.next/cache/fetch-cache` antes del build web y curls de [`V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md`](../../audits/V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md) §8. Después QA manual de E1 §7, E2 (Google Maps real) y E3 §9.
- **G12.1–G12.4:** desplegados (deploy G12, migraciones 113 y 114 aplicadas). Pendiente: QA manual post-deploy de los cierres G12.1, G12.2 y G12.4; decisión del operador sobre habilitar Eventos al público (`event` «comingSoon»).
- **G11 (visual/UX):** completo en código, sin migrations ni cambios de API; viaja con el próximo deploy web (puede ir junto con G10 A+B+C+D o después). Post-deploy: QA manual de [`V3_3_G11_VISUAL_UX_CLOSING.md`](../../audits/V3_3_G11_VISUAL_UX_CLOSING.md).

0. **G10 COMPLETE en código** (G10.0 → G10.E, [`V3_3_G10_CLOSING.md`](../../audits/V3_3_G10_CLOSING.md)). **Todavía NO desplegado.** Release = **A+B+C+D juntos** (una sola unidad) cuando el operador lo indique, con el runbook [`V3_3_G10_PRODUCTION_DEPLOY.md`](../../runbooks/V3_3_G10_PRODUCTION_DEPLOY.md): 19 pasos, `shared` build antes de la API, STOP si el dry-run difiere del A0, integridad con `pnpm --filter api run benefit-settlements:audit-integrity` (corregida en E1) + `scripts/ops/g10-e4-post-backfill-verify-readonly.sql`. Rollback de código solo antes del backfill `--confirm`; después, forward-fix only (no hay rollback destructivo prometido). Post-deploy: QA manual + contrato de los 5 descuentos sin cobertura.
1. **Push/deploy acumulado** G7.11 + G7.12 + G8.0–G8.13 cuando el operador lo pida. Cero migrations nuevas. Orden y comandos: `V3_3_G8_COURTESIES_CLOSING.md` §8 (solo el runbook). **No** pushear ni desplegar desde el agente.
2. **QA manual** post-deploy: `V3_3_G8_MANUAL_QA_CHECKLIST.md` + checklists G7.11/G7.12. Etapas 1–9 siguen acumuladas.
3. **G9** solo con instrucción explícita. G8 ya está cerrado en código.
4. PostgreSQL local ya está al día (111). Lo que sigue sin script es concurrencia de funding/crédito y un escenario seed de settlements G7.12 (la concurrencia de sobrepago CASH por descuento quedó cubierta en `test:g10-discount-payments-db`). No marcarlos PASS.
