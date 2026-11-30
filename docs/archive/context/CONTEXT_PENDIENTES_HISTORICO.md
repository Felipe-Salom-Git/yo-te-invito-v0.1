> **ARCHIVO HISTÓRICO — no usar como fuente de estado.** CONTEXT_PENDIENTES.md (checklist acumulativo previo, 850 ítems: 618 marcados, 232 abiertos al 2026-11-30). El backlog vigente es docs/roadmap/BACKLOG.md; este archivo se conserva como fuente de detalle por ítem.

# CONTEXT_PENDIENTES.md — Checklist de seguimiento

Lista viva de **pendientes y mejoras**. Marcá con `[x]` lo completado.

**Convención:** `- [ ]` pendiente · `- [x]` hecho

**Rama activa:** `feat/v1-s03-api-foundation` · HEAD: ver `git log -1` (2026-11-28)

**Handoff nuevo chat:** [`NEXT_CHAT_HANDOFF.md`](../../context/NEXT_CHAT_HANDOFF.md)

---

## V3.4 — Etapa 3.2 — Renovación segura del token y continuidad de sesión

Auditoría: [`V3_4_E3_2_AUTH_SESSION_AUDIT.md`](../../audits/V3_4_E3_2_AUTH_SESSION_AUDIT.md) · Cierre y runbook: [`V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`](../../audits/V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md) · local, **sin push / sin deploy**

- [x] Slice 1 `c684aba` — auditoría extremo a extremo de ciclo de vida de sesión Web, API y Scanner
- [x] Slice 2 `579c825` — migración aditiva `20261128150000_auth_refresh_sessions` (116), `AuthSessionService` con hashes SHA-256, rotación concurrente multi-instancia (`SELECT ... FOR UPDATE` + `graceUntil`), detección de replay (`TOKEN_REUSE`), `POST /auth/refresh`, `POST /auth/logout`, revocación en cambio de clave/suspensión/baja y verificación viva de roles en ambos guards
- [x] Slice 3 `0eb698b` — custodia server-side en JWE `HttpOnly` de NextAuth (`serverRefresh.ts`), login credenciales en 1 sola llamada, coordinador single-flight + multi-pestaña (`clientRefreshCoordinator.ts`), estabilidad de `RepositoriesProvider`, sin reintento automático de mutaciones sensibles y fallback E3.1
- [x] Slice 4 `f263ab0` — Scanner V3 independiente con rutas `/api/scanner-auth/{login,refresh,logout}`, cookie `yti_scanner_rt` (`HttpOnly; SameSite=Strict`), protección CSRF, postergación con `isScannerBusy()` y preservación de cola offline (`ScannerOfflineDB`) + refresh previo a `syncOfflineValidations`
- [x] Slice 5 — suites automatizadas (`test:v34-e32-auth-unit` 33/33, `test:web-e32-auth-refresh` 38/38, `test:v34-e32-auth-http` 70/70 multi-instancia + PostgreSQL), regresiones G10–G12 y E1–E3.1 PASS, 4 builds PASS y runbook de deploy seguro
- [ ] Producción: ejecutar deploy siguiendo orden de [`V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`](../../audits/V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md) §6 (4 builds `shared -> api -> web -> scanner` -> `prisma migrate deploy` aplicando **solo** migración #116 `20261128150000_auth_refresh_sessions` -> `systemctl restart yti-api yti-web yti-scanner`; rollback seguro únicamente a `1ec401f`) y fijar `AUTH_LEGACY_JWT_UNTIL` explícito a `fecha_deploy + 8 días`
- [ ] QA manual post-deploy en navegador/dispositivo real: continuidad tras >15 min en Web, logout entre pestañas y reconexión offline en Scanner PWA

---

## V3.4 — Hotfix E3.1 — Locales gastronómicos ausentes / caché público

Cierre: [`V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md`](../../audits/V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md) · local, **sin push / sin deploy / sin migrations** · deploy solo web

- [x] Slices 1–2 `1c958df` — diagnóstico end-to-end y reproducción: token de API vencido con sesión web vigente → `/public/events` 401, descuentos/mapa 200; caché descartada
- [x] Slice 3 `47b4160` + `32dcbc8` + `a3eae7c` — fin de sesión web al vencer el token (toast, una vez), 401 sin reintento, error ≠ vacío con «Reintentar» dirigido, subcategoría elegida sin umbral ≥5
- [x] Slice 4 `b399e3c` — regresiones 12 áreas (HTTP+DB 19, web 48)
- [x] Slice 5 — regresión 34/34, 4 builds PASS, docs
- [ ] Producción: confirmar en DevTools `/public/events` → 401 `Invalid or expired token` antes del deploy (workaround: cerrar sesión e iniciar de nuevo)
- [ ] Producción: consulta read-only de drift (perfiles ACTIVE sin evento público aprobado) — cierre §8
- [ ] (Preexistente) `/public/category-banners` sin filtro de perfil ACTIVE ni gate «Próximamente»
- [ ] (Preexistente) chips de subcategorías muestran «Todavía no hay subcategorías» cuando `/public/subcategories` falla
- [x] (Decisión de producto — resuelta en E3.2) alinear duración de sesión NextAuth con el token de API mediante sesiones revocables `AuthSession` y refresh token opaco rotativo

---

## V3.4 — Etapa 3 — Caché, actualizaciones PWA y experiencia de instalación

Auditoría: [`V3_4_E3_CACHE_PWA_AUDIT.md`](../../audits/V3_4_E3_CACHE_PWA_AUDIT.md) · Cierre: [`V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md`](../../audits/V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md) · local, **sin push / sin deploy / sin migrations / sin cambios de Nginx**

- [x] E3.1 `ff7fbce` — auditoría de capas: causas confirmadas C1–C7, probables P1–P3, ECONNREFUSED explicado
- [x] E3.2 `2f0ac81` — fichas/legal/sitemap sin Data Cache, sitemap por request (0 `ECONNREFUSED`), frescura pública al volver a la pestaña, mutaciones marcan vencido lo público, reset por identidad, mapa 60 s, API `private, no-cache`
- [x] E3.3 `3359c1f` — «Instalar Yo Te Invito» (nativo / iOS / in-app), manifest `id`/`scope`, íconos `/pwa/*`, `ScannerPwaCta` sin prompt ajeno
- [x] E3.4 `74784b6` — build id automático, `/api/app-version` (web + scanner), banners «Actualizar» / «Actualizar scanner» sin recarga automática ni bucles
- [x] E3.5 — tests 65 + 41 + 31 + 46, regresión 18/18, 4 builds PASS, docs
- [ ] Deploy: `rm -rf apps/web/.next/cache/fetch-cache` una vez antes del build web + curls del cierre §8 (sin migrations, `shared` antes de la API)
- [ ] Confirmar en el VPS que no hay CDN / caché delante de Nginx (P1: sin `Age` / `X-Cache: HIT` en `/home` y `/api/app-version`)
- [ ] QA en dispositivos reales: Android / desktop / iPhone / in-app (instalación), banner post-deploy con sesión conservada, scanner ocupado en puerta, mapa tras publicar/archivar (cierre §9)
- [ ] (Preexistente, no E3) rail «Nuevos» de la home: `dateFrom=YYYY-MM-DD` → API 400 `Invalid datetime` (`lib/query/home.ts`)
- [ ] (Opcional) SW con caché offline para la web — descartado en E3; reevaluar solo con necesidad concreta

---

## V3.4 — Etapa 2 — Mapa gastronómico interactivo con pins personalizados

Auditoría: [`V3_4_E2_GASTRO_MAP_DISCOVERY.md`](../../audits/V3_4_E2_GASTRO_MAP_DISCOVERY.md) · Cierre: [`V3_4_E2_GASTRO_MAP_CLOSING.md`](../../audits/V3_4_E2_GASTRO_MAP_CLOSING.md) · Módulo: [`gastro-map.md`](../../components/gastro-map.md) · local, **sin push / sin deploy / sin migrations**

- [x] E2.1 `df078f7` — contrato público `GET /public/gastro-locations/map` (4 queries constantes, sin datos privados) + hook web
- [x] E2.2 `8004d10` — mapa sobre el loader existente, pin oficial (PNG, ancla en la punta), clustering propio, entrada desde la categoría
- [x] E2.3 `728c31c` — tarjeta única, selector de grupo en el mismo punto, listado accesible, link a la ficha
- [x] E2.4 `063fdb9` — filtros (ciudad, subcategorías, tags, nombre), estados, reset, mobile 320–430 px
- [x] E2.5 — tests (DB 35, geometría 44, filtros/tarjeta 33, layout 28), regresión 25/25, builds PASS, docs
- [ ] Smoke manual con `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` real (la QA usó un SDK simulado; sin tiles reales)
- [ ] Migrar `google.maps.Marker` (deprecado, sin fecha de retiro) a `AdvancedMarkerElement` (requiere `mapId`)
- [ ] «Cerca de mí» (opcional; solo con interacción explícita, nunca automático)
- [ ] Revisar la altura de la tarjeta en pantallas ≤ 568 px de alto (68 % del mapa a 320×568)
- [ ] Push + deploy cuando el operador lo indique (sin migrations; `shared` antes de la API)

---
## V3.4 — Etapa 1 — QR gastronómicos sin límite comercial

Auditoría: [`V3_4_E1_GASTRO_QR_LIMITS_AUDIT.md`](../../audits/V3_4_E1_GASTRO_QR_LIMITS_AUDIT.md) · Cierre: [`V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING.md`](../../audits/V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING.md) · local, **sin push / sin deploy**

- [x] E1.1 `8a0ab42` — auditoría: 15 límites clasificados (3 comerciales: único `(discountId, email)`, reutilización del claim activo, error tras usar/vencer/cancelar)
- [x] E1.2 `5d020dd` — cada solicitud = QR nuevo; migration relajante `20261128120000_gastro_claim_unlimited_requests` (aplicada **solo en local**); `requestKey` por submit (único `(discountId, email, requestKey)`, concurrencia segura); ventana antiabuso 20 / 15 min por email (429)
- [x] E1.3 `c992b07` — «Solicitar otro QR de este descuento» en `/descuentos/reclamo/:claimId` (solo `PUBLIC_REQUEST`); `QrPreparingOverlay` intacto
- [x] E1.4 `dc6df89` — `test:gastro-unlimited-claims` 57/57, `test:v34-gastro-unlimited-claims-db` 22/22 (PostgreSQL), `test:web-gastro-another-qr` 13/13; regresión 87/87 + `test:gastro-discount-scan` HTTP 11/11
- [x] E1.5 — cierre + docs; builds shared/api/web/scanner PASS
- [ ] Push + deploy con la migration 115 (`migrate deploy`, `shared` antes de la API) cuando el operador lo indique
- [ ] QA manual post-deploy (lista en el cierre §7)
- Nota: la ventana antiabuso es en memoria y por proceso (válido con un solo proceso `yti-api`)
- Nota (preexistente, no V3.4): el Postgres local registra `20260324103000_referrer_self_onboarding_fields`, ausente en el repo; no se tocó

---

## V3.3 — Expansión Gastronomía (post Etapa 9)

Auditoría: [`V3_3_GASTRO_EXPANSION_DISCOVERY_AUDIT.md`](../../audits/V3_3_GASTRO_EXPANSION_DISCOVERY_AUDIT.md)

### G1 — Multi-local isolation hardening

- [x] G1.1 Admin discount `profileId` path scope (`loadDiscount` → 404 cross-profile)
- [x] G1.2 `GASTRO_OWNER` validate scoped to authorized `GastroProfile` (QR + shortCode)
- [x] G1.3 Validations UI + reviews multi-local + legacy event discount ownership
- [x] G1.4 Cross-profile isolation test suite (`test:gastro-cross-profile-isolation`)

### G2 — Taxonomía Gastro consistente

- [x] G2.1 Lectura canónica multi-subcategoría (DTO public/admin + `resolveGastroPrimarySubcategoryName`)
- [x] G2.2 Portal multi-subcategoría (primary-first + validación tenant/categoría)
- [x] G2.3 Tags vía `ContentTag`/`EventTag` (sin modelos Gastro paralelos)
- [x] G2.4 Admin view/edit taxonomy (`subcategoryIds`/`tagIds` + detalle separado)
- [x] G2.5 Público/discovery (ficha multi + filtro OR legacy/junction)
- [x] G2.6 Compat suite `test:gastro-taxonomy-compat` + context docs

### G3 — GastroContent + galerías

- [x] G3.1 `galleryUrls` Json + migration backfill `imageUrl` + shared helpers
- [x] G3.2 API CRUD profile-scoped (`list/create/get/archive/reorder`)
- [x] G3.3 Gallery upload/remove/reorder field (GCS reuse)
- [x] G3.4 Portal `/gastro/contenido` scoped to active local
- [x] G3.5 Public `/gastronomicos/[id]` publicaciones antes de descuentos
- [x] G3.6 Admin panel + lifecycle hardening + context docs

### G4 — Métricas por local y por descuento

- [x] G4.1 Discovery analytics (`docs/audits/V3_3_G4_ANALYTICS_DISCOVERY.md`) + modelo `GastroProfileView`
- [x] G4.2 Tracking page view ficha pública
- [x] G4.3 Aggregations local
- [x] G4.4 Dashboard Gastro por local
- [x] G4.5 Admin métricas local
- [x] G4.6–G4.10 Métricas por descuento
- [x] G4.11 Tests + hardening

**Deploy note:** migrations G3/G4 aplicadas en local y **en producción** (confirmado en R0 2026-10-22: `111 migrations found` / `No pending migrations to apply.`):

```text
20261022120000_gastro_content_gallery_urls
20261022140000_gastro_profile_views
```

**Issue preexistente (no G4/G5):** `apps/web/lib/categories/subcategoryRailThreshold.test.ts` falla `tsc` por módulo `vitest` ausente — verificado previo a G4; no bloquear G5.

### G5 — Commercial Agreement en aprobación de descuentos

- [x] G5.1 Resolver agreement vigente (`resolveApplicable` + `GET …/resolve`)
- [x] G5.2 Contexto comercial en UI de aprobación ADMIN
- [x] G5.3 Crear/reemplazar agreement desde el flujo (partner-scoped)
- [x] G5.4 Gate de aprobación sin agreement (**bloquea** approve si no hay CURRENT)
- [x] G5.5 Snapshot regression + cierre docs

**Dominio:** `BenefitCommercialAgreement` por `GastroProfile` — **no** FK en `GastroDiscount`.

**Gate (conservador):** sin acuerdo vigente del local → `BENEFIT_AGREEMENT_NOT_FOUND` en `approve`.

### G6 — Reporting económico por descuento

- [x] G6.1 Traceability discount → validation → allocation
- [x] G6.2 Economic summary contract
- [x] G6.3 Admin economic metrics UI
- [x] G6.4 CASH drilldown (settlement-labeled)
- [x] G6.5 BARTER drilldown + partner ledger
- [x] G6.6 Semantic hardening
- [x] G6.7 Accounting regression tests

**Regla:** sin `cashTransferredByDiscount` / `barterConsumedByDiscount` inventados. G4 operativo ≠ G6 económico.

**APIs:** `GET …/economic-traceability`, `GET …/economic-metrics` (ADMIN, scope profile+discount).

**Deploy note:** ver G4 — migrations G3/G4 aplicadas en local y producción.

**Issue preexistente (fuera de G6):** `subcategoryRailThreshold.test.ts` / vitest.

### G7 — QA global + cierre expansión

- [x] G7.1 Settlement unique review — partial unique indexes ya existen; sin migration nueva
- [x] G7.2 DB integration — **PASS** local 2026-10-22 (`V3_3_G7_DB_INTEGRATION_STATUS.md`; Docker + migrate deploy + smoke)
- [x] G7.3–G7.7 Manual QA checklist escrito + unit scripts PASS (`V3_3_G7_MANUAL_QA_CHECKLIST.md`) — **browser aún PENDIENTE**
- [x] G7.8 Builds — shared/api/web/scanner PASS; web tsc vitest PREEXISTING (`V3_3_G7_BUILD_STATUS.md`)
- [x] G7.9 Closing — `V3_3_GASTRO_EXPANSION_CLOSING.md`

**Release readiness:** DB local OK. G1–G7.10 **desplegado** en producción (R0, `6edb60c`). Sin merge. No G8.

**Hotfix pre-deploy (AuthModule):** absorbido en repo — `BenefitAgreementsModule`, `BenefitSettlementsModule`, `CourtesyCreditLedgerModule`, `MarketingPreferencesModule` importan `AuthModule` (necesitan `JwtOrDevAuthGuard`). Alinea el hotfix manual del VPS; el stash prod no debe reaplicarse ciegamente tras pull.

### G7.10 — QA fixes + onboarding refinement

- [x] G7.10.1–.9 código + commits (`51708fd`…`7d83c75`); cierre docs `6edb60c` — [`V3_3_G7_10_QA_FIXES_CLOSING.md`](../../audits/V3_3_G7_10_QA_FIXES_CLOSING.md)
- [x] G7.10.10 builds shared/api/web/scanner **PASS**; asserts signup/Bariloche **PASS**
- [x] Push + deploy R0 (`6edb60c`; `migrate deploy` sin pendientes). Merge: **NO**
- [x] Manual QA post-deploy: 1, 3, 6, 8, 9, 10 PASS · 2 PASS + mejora · 5 PARTIAL (bug UX) · 7 PASS + polish
- [ ] QA 4 rails secundarios — **PENDING por falta de datos** (no es bug)

### G7.11 — Post-QA fixes / UX Gastronomía

Cierre: [`V3_3_G7_11_POST_QA_FIXES_CLOSING.md`](../../audits/V3_3_G7_11_POST_QA_FIXES_CLOSING.md)

- [x] G7.11.1 Valoraciones: cambio de local refresca reviews (URL sync conserva `profileId`) — `b82c4af`
- [x] G7.11.2 `/gastro/local`: «Ver ficha» en modal (reusa `GastroLocalPreview`; sin preview inline) — `a7715fc`
- [x] G7.11.3 Ficha pública: mini mapa compacto en sidebar (`EventLocationSection compact`) — `865c82f`
- [x] G7.11.4 Admin descuento → **Liquidar** (GASTRO + local preseleccionado/readonly; body partner+period; sin backend) — `ecb7974`
- [x] Builds shared/api/web/scanner PASS; sin migrations
- [ ] Push / deploy G7.11 — **NO** hasta instrucción
- [ ] QA browser G7.11 post-deploy (checklist en cierre)

### G7.12 — Operación completa de Liquidaciones

Cierre: [`V3_3_G7_12_SETTLEMENT_OPERATIONS_CLOSING.md`](../../audits/V3_3_G7_12_SETTLEMENT_OPERATIONS_CLOSING.md) · Discovery: [`V3_3_G7_12_SETTLEMENT_OPERATIONS_DISCOVERY.md`](../../audits/V3_3_G7_12_SETTLEMENT_OPERATIONS_DISCOVERY.md)

- [x] G7.12.0–.11 detalle, pendientes, asignación por selección, transferencias parciales (también tras CLOSED), `proofUrl`, reversión con motivo, desglose BARTER, historial, estado derivado, contexto desde descuento, listado — `3570ccc`…`75c81ac`
- [x] G7.12.12–.13 tests seguridad + económicos (`test:benefit-settlement-operations`) — `87d912f`
- [x] Builds shared/api/web/scanner PASS; **sin migrations**
- [x] `test:gastro-cross-profile-isolation` **PASS** (exit 0, 13 assertions; predicados cableados en admin/owner/scanner) — **G7.12 cerrada localmente**
- [ ] DB integration settlements (script dedicado de G7.12) — en G8.12 la conexión a Postgres **sí** está (111 migrations al día), pero el script sigue sin escenario seed → **NO EJECUTADO**. La elegibilidad, el allocate y el cruce de local de cortesías sí corrieron en DB real vía `test:gastro-courtesy-accounting`
- [ ] Upload privado de comprobantes (URLs firmadas) — diferido
- [ ] QA browser G7.12 (checklist en cierre)
- [ ] Push / deploy G7.11 + G7.12 — **NO** hasta confirmación explícita

### G8.0 — Discovery Cortesías Gastro (docs only)

Discovery: [`V3_3_G8_COURTESY_DISCOVERY.md`](../../audits/V3_3_G8_COURTESY_DISCOVERY.md) · Roadmap: [`V3_3_G8_G9_ROADMAP.md`](../../context/V3_3_G8_G9_ROADMAP.md)

- [x] G8.0 auditoría: dominio, portal, `/me`, scanner, emails, agreement, accounting, Studio, shortCode, approval. **Sin código ni migrations**
- [x] Conclusión: **extender** `GastroDiscount(COURTESY_ONLY)` + `GastroCourtesyCampaign` + `GastroDiscountClaim(COURTESY)`; **no** crear `CourtesyCoupon`
- [x] **Decisiones D1–D5 aprobadas** (ver roadmap). D1: cortesía financiada con Courtesy Credit ⇒ NO elegible para settlement; no financiada ⇒ elegible. **Implementada en G8.11**

### G8.11 — Accounting de cortesías (D1)

Discovery: [`V3_3_G8_11_COURTESY_ACCOUNTING_DISCOVERY.md`](../../audits/V3_3_G8_11_COURTESY_ACCOUNTING_DISCOVERY.md) · Cierre: [`V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING.md`](../../audits/V3_3_G8_11_COURTESY_ACCOUNTING_CLOSING.md)

- [x] **Regla:** cortesía financiada = **uso operativo, NO facturable** (sin CASH, sin BARTER, sin crédito nuevo); cortesía no financiada = **facturable**
- [x] G8.11.0 audit — `a2b8786`: trazabilidad validation → discount → campaign → `DEBIT_COURTESY` con relaciones existentes; **sin migration**
- [x] G8.11.1–G8.11.8 — `13c2992`: regla canónica `resolveGastroValidationSettlementEligibility` (shared), exclusión en el discovery (backend), `BENEFIT_SETTLEMENT_VALIDATION_FUNDED_COURTESY` en allocate + re-check en tx + guard en el ledger (`CREDIT_FROM_SETTLEMENT`), `fundedCourtesyExcludedCount` / `fundedCourtesyUsageCount`, snapshots intactos
- [x] G8.11.9 — `c591f0a`: G6 `settlementBillability` + `courtesyFunding`; integridad WARNING `FUNDED_COURTESY_ALLOCATED` (legacy); copy UI "Cortesía financiada con crédito · No facturable"
- [x] Tests `test:gastro-courtesy-accounting` (74) + regresión settlement/G6/ledger/funding/cortesías/cross-profile **PASS**; builds shared/api/web/scanner **PASS**
- [x] **DB integration PASS** — PostgreSQL local (Docker, 111 migrations al día), servicios reales, tenant aislado borrado al final
- [ ] Reversión de `DEBIT_COURTESY` al cancelar cortesía sin usos — **DEFERRED** (requiere `REVERSAL` positivo / semántica de ledger nueva; propuesta en discovery §6)
- [ ] Auditar datos reales de producción (allocations legacy de cortesías financiadas → WARNING de integridad + `ADJUSTMENT` manual)
- [ ] QA browser G8.11 (checklist en cierre)

### G8.12 + G8.13 — Regresión y cierre — **G8 COMPLETE**

Cierre: [`V3_3_G8_COURTESIES_CLOSING.md`](../../audits/V3_3_G8_COURTESIES_CLOSING.md) · Readiness: [`V3_3_G8_RELEASE_READINESS.md`](../../audits/V3_3_G8_RELEASE_READINESS.md) · QA: [`V3_3_G8_MANUAL_QA_CHECKLIST.md`](../../audits/V3_3_G8_MANUAL_QA_CHECKLIST.md)

- [x] G8.12 regresión (multi-local, lifecycle, approval, agreement, delivery, scanner, shortCode, Studio, emails, portal, admin, accounting, G6, G7.12) — **exit 0**. Sin bug BLOCKER/REGRESSION. Sin commit de código
- [x] Builds shared / api / web / scanner **PASS**. Web `tsc --noEmit` **PREEXISTING** (`vitest` en `subcategoryRailThreshold.test.ts`)
- [x] Schema local: 111 migrations, up to date. G7.11–G8.13 = **cero** migrations
- [x] DB real: escenarios A–H de accounting (funding, elegibilidad, guard, CASH/BARTER, cierre, reporting, snapshot, cross-profile)
- [x] G8.13 docs de cierre, readiness y checklist. Contextos actualizados. **G8 COMPLETE**
- [ ] DB integration de lifecycle, scanner, portal, emails, Studio y shortCode contra filas reales — **no existe E2E**; cubierto solo por Prisma falso. No marcar PASS
- [ ] Escenario seed de `test:benefit-settlement-operations` y escritura DB de `test:benefit-commercial-agreements` (faltan partners seed)
- [ ] Concurrencia de funding / crédito / overpayment — sin script
- [ ] QA manual post-deploy (checklist G8 + G7.11 + G7.12)
- [ ] Push / deploy acumulado G7.11 + G7.12 + G8 — **NO** hasta confirmación explícita
- [x] G9 — **COMPLETE** local (sin push/deploy). Cierre: [`V3_3_G9_UX_CLOSING.md`](../../audits/V3_3_G9_UX_CLOSING.md). Discovery [`V3_3_G9_UX_DISCOVERY.md`](../../audits/V3_3_G9_UX_DISCOVERY.md)
- [ ] QA manual global G7.11 + G7.12 + G8 + G9 — después del cierre local, no antes
- [ ] Push / deploy acumulado — **NO** hasta confirmación explícita

> **2026-11-02 (operador):** producción ya desplegada con G7.11–G9.

### G10 — Contratos, liquidaciones y pagos por descuento

**Estado (2026-11-02): G10 COMPLETE en código (G10.0 → G10.E), no desplegado.** Cierre: [`V3_3_G10_CLOSING.md`](../../audits/V3_3_G10_CLOSING.md).

Discovery: [`V3_3_G10_DISCOUNT_COMMERCIAL_ACCOUNTING_DISCOVERY.md`](../../audits/V3_3_G10_DISCOUNT_COMMERCIAL_ACCOUNTING_DISCOVERY.md)

**Problema:** `BenefitCommercialAgreement` es por `GastroProfile` → todos los descuentos del local comparten tarifa/historial; el approval usa el CURRENT del local; `BenefitSettlementTransfer` solo conoce el settlement → atribución de pagos por descuento **NOT EXACT** (no existe relación persistida).

**Target recomendado:** agreement discount-scoped (Opción A: `gastroDiscountId` en `BenefitCommercialAgreement`, legacy profile rows solo históricas); settlement sigue partner+período; pago CASH exacto vía `gastroDiscountId` en `BenefitSettlementTransfer` (P1); CANJE = allocate BARTER por validaciones del descuento (motor existente, sin modelo nuevo). D1 sin cambios.

- [x] G10.0 Discovery (docs only, sin código, sin migration)
- [x] Decisiones D-G10-1…D-G10-10 **cerradas** por el operador (2026-11-02)
- [x] G10.A0 Pre-flight read-only en producción — PASS WITH WARNINGS (6 perfiles sin agreement legacy → sin cobertura, fail-closed; 11 validaciones pendientes; 0 settlements GASTRO con allocations; 0 cortesías financiadas)
- [x] G10.A Schema + agreements por descuento + backfill + pricing — **local**, commits `83d61ab`…`5996b0a`. Cierre: [`V3_3_G10_A_DISCOUNT_AGREEMENTS_CLOSING.md`](../../audits/V3_3_G10_A_DISCOUNT_AGREEMENTS_CLOSING.md). Migration `20261102120000_benefit_agreement_discount_scope` aplicada **solo en local**. DB integration PASS. Builds PASS
- [x] G10.B Approval por descuento + UI de contrato — **local**, commits `af110bb`…(B5). Cierre: [`V3_3_G10_B_DISCOUNT_AGREEMENT_APPROVAL_UI_CLOSING.md`](../../audits/V3_3_G10_B_DISCOUNT_AGREEMENT_APPROVAL_UI_CLOSING.md). Gate único `GastroDiscountAgreementGateService` (discount → CURRENT del descuento; financiada sin lookup) en approve / approveCourtesy / reactivación / `sendQrEmail`; on-behalf y cortesía ADMIN no financiada crean descuento + contrato en una tx (D-G10-4); UI "Contrato comercial" en el detalle del descuento (crear / cambiar / cerrar / historial / legacy read-only / alerta); `/admin/liquidaciones/acuerdos` por descuento (filtros, badge Legacy, alta Local → Descuento); panel G5 del local eliminado; emails "contrato comercial de este descuento". Sin migrations nuevas. DB integration PASS. Builds PASS
- [x] G10.C Resumen económico por descuento (ADMIN + GASTRO read-only) — **local**, commits `41539e4`…(C5). Cierre: [`V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING.md`](../../audits/V3_3_G10_C_DISCOUNT_ECONOMIC_SUMMARY_CLOSING.md). `GastroDiscountEconomicSummaryService` único para ambos públicos; `GET /admin/gastronomicos/:profileId/descuentos/:discountId/economic-summary` y `GET /gastro/discounts/:id/economic-summary` (redactado: sin notas, actores ni `proofUrl`). CASH generado/pagado EXACT; pendiente `SETTLEMENT_LEVEL` si hay transfers sin descuento donde el descuento debe CASH (nunca prorratea); CANJE base + crédito del ledger; legacy `PARTNER_LEVEL_LEGACY`. UI: "Métricas económicas" (reemplaza panel G6) y "Contrato y liquidaciones" (portal). Sin migrations. DB integration PASS (A–I). Builds PASS
- [x] G10.D Pagos exactos CASH / CANJE — **local**, commits `1553f26`…(D5). Cierre: [`V3_3_G10_D_EXACT_DISCOUNT_PAYMENTS_CLOSING.md`](../../audits/V3_3_G10_D_EXACT_DISCOUNT_PAYMENTS_CLOSING.md). Transfer GASTRO nueva exige `gastroDiscountId` (D-G10-7; ACTIVITY sin cambios); guard de sobrepago por descuento + guard de settlement dentro de Serializable + `FOR UPDATE` (retry de conflictos serializables: concurrencia ⇒ una PASS, una sobrepago); audit register/reversa con `gastroDiscountId`. `allocate` con `gastroDiscountId` (aislamiento por descuento) + `GET …/descuentos/:discountId/pending-validations`. UI: "Liquidar validaciones" (CASH / CANJE por selección explícita, sin contrato visible y deshabilitada), "Registrar pago" / "Revertir pago" (modal con motivo). `/admin/liquidaciones/:id`: Descuento / Local, EXACT vs «Pago legacy sin atribución» SETTLEMENT_LEVEL, formulario GASTRO exige descuento. Integridad `DISCOUNT_CASH_OVERPAYMENT` + `TRANSFER_DISCOUNT_SCOPE_MISMATCH`. Sin migrations. DB integration PASS (escenarios 1–13 + concurrencia). Builds PASS
- [x] G10.E Release readiness — **local**, commits `307b1af` (E1), `af6c010` (E2), `ab92be7` (E3), `89ccd38` (E4), cierre (E5). Cierre global: [`V3_3_G10_CLOSING.md`](../../audits/V3_3_G10_CLOSING.md). E1: reporting/precisión confirmados; CLI `benefit-settlements:audit-integrity` corregida (crasheaba por `tenantId` indefinido y no corría chequeos G10) → misma lógica que `GET /admin/benefit-reporting/integrity`, read-only, exit 2 con ERROR; audit de liquidación con atribución de transfers; suite `test:g10-release-reporting-integrity-db`. E2: 102 suites, 97 PASS, 5 fallas de entorno / previas fuera de G10, 0 regresiones ([`V3_3_G10_E2_REGRESSION.md`](../../audits/V3_3_G10_E2_REGRESSION.md)); `test:gastro-discount-scan` por primera vez contra PostgreSQL + HTTP (fixture corregido). E3: ensayo de release en DB descartable PASS ([`V3_3_G10_E3_DB_REHEARSAL.md`](../../audits/V3_3_G10_E3_DB_REHEARSAL.md)). E4: [`V3_3_G10_RELEASE_READINESS.md`](../../audits/V3_3_G10_RELEASE_READINESS.md) + runbook [`V3_3_G10_PRODUCTION_DEPLOY.md`](../../runbooks/V3_3_G10_PRODUCTION_DEPLOY.md). E5: [`V3_3_G10_MANUAL_QA_CHECKLIST.md`](../../audits/V3_3_G10_MANUAL_QA_CHECKLIST.md). Builds PASS. **G10 COMPLETE en código**
- [ ] **Push + deploy G10.A + B + C + D (una sola unidad, no parcial)** — seguir el runbook de 19 pasos (backup GCS → pull ff-only → install → `shared` build **antes** de la API → generate → builds → `migrate deploy` → restart → health → backfill dry-run → comparar con A0 (**STOP** si difiere) → `--confirm` → segundo dry-run (0) → integridad → smoke → QA). Producción: **NO** ejecutado. Rollback: código antes del backfill; después, forward-fix only
- [ ] QA manual G10 post-deploy — checklist único [`V3_3_G10_MANUAL_QA_CHECKLIST.md`](../../audits/V3_3_G10_MANUAL_QA_CHECKLIST.md) (reemplaza las listas de los cierres B / C / D)
- [ ] Post-deploy operativo: cargar el contrato de los 5 descuentos ACTIVE/APPROVED sin cobertura (A0); no se inventan precios
- [ ] Deuda (no bloquea): fixtures de smokes HTTP `test:door-scan` / legales (scope `ScannerAccount`, dev user ADMIN), assert previo de `test:auth-resend-verification`, pantalla ADMIN de cortesía no financiada, upload privado de comprobantes

> **2026-11-02 (operador):** G10 + G11.1 + G11.2 **cerrados y desplegados**.

### G11 — Visual / UX post-G10

- [x] G11.1 + G11.2 — **COMPLETE** y desplegado (según operador). Cierre: [`V3_3_G11_VISUAL_UX_CLOSING.md`](../../audits/V3_3_G11_VISUAL_UX_CLOSING.md)
- [ ] QA manual G11 (lista en el cierre)

### G12.1 — QR loading UX, ficha mobile, denunciar valoraciones, vistas por local

Cierre: [`V3_3_G12_1_UX_REVIEWS_METRICS_CLOSING.md`](../../audits/V3_3_G12_1_UX_REVIEWS_METRICS_CLOSING.md) · **desplegado** (deploy G12)

- [x] 12.1-A `f004f47` — `QrPreparingOverlay` en claims, cortesías, envío admin y QR Studio
- [x] 12.1-B `8e58196` — modales públicos bajo navbar / safe area en mobile (`public-modal-viewport` / `public-modal-panel`)
- [x] 12.1-C `dff5c4a` — «Denunciar» valoración gastro por local (mismo `ReviewDisputeRequest` + `/admin/review-disputes`); migration aditiva `20261102150000_review_dispute_gastro_scope` aplicada en producción (deploy G12)
- [x] 12.1-D `797299f` — `viewCount` por local (`GastroProfileView`) en `/gastro/local`
- [x] 12.1-E — regresión 33 suites PASS, builds shared/api/web/scanner PASS
- [x] Push + deploy G12.1 — `prisma migrate deploy` aplicó `20261102150000_review_dispute_gastro_scope` (deploy G12)
- [ ] QA manual G12.1 post-deploy (lista en el cierre)
- [ ] `smoke:reviews` HTTP con credenciales — NO EJECUTADO

### G12.2 — Eventos publicitarios de locales gastro

Cierre: [`V3_3_G12_2_GASTRO_PROMOTIONAL_EVENTS_CLOSING.md`](../../audits/V3_3_G12_2_GASTRO_PROMOTIONAL_EVENTS_CLOSING.md) · **desplegado** (deploy G12)

- [x] 12.2-A `272646a` — `Event.gastroProfileId` (FK RESTRICT, CHECK productora XOR local); migration aditiva `20261102170000_event_gastro_promo_owner` aplicada en producción (deploy G12)
- [x] 12.2-B `bbc642a` — `/gastro/promo-events*` + pestañas Publicaciones / Eventos en `/gastro/contenido`
- [x] 12.2-C `8ac7571` — discovery / búsqueda / detalle público (organizador = local, sin compra)
- [x] 12.2-D `b1ba75e` — bloque Eventos en `/gastronomicos/:id` + galería del evento
- [x] 12.2-E — admin (origen, filtro, aprobar / rechazar, notificaciones), 36 suites + DB + HTTP 21/21, builds PASS
- [x] Push + deploy G12.1 + G12.2 (2 migrations aditivas aplicadas en el deploy G12)
- [ ] QA manual G12.2 post-deploy (lista en el cierre)
- [ ] Decisión operador: habilitar Eventos al público (`event` sigue «comingSoon»; hasta entonces solo roles preview ven el catálogo)

### G12.3 + G12.4 — Ficha mobile bajo navbar + selector moderno de ubicación para eventos

Cierre: [`V3_3_G12_4_EVENT_LOCATION_PICKER_CLOSING.md`](../../audits/V3_3_G12_4_EVENT_LOCATION_PICKER_CLOSING.md) · **desplegado** (deploy G12, rama en `878a205`), **sin migrations**

- [x] G12.3 `9cfd88b` — hero público con min-height (`publicHeroLayout`), contenido mobile bajo la navbar
- [x] 12.4-A `92364ee` — validación por campo compartida + errores inline en `EventLocationFields`; perfil gastro sin errores en Provincia, ciudad obligatoria
- [x] 12.4-B `ad27d4c` — evento gastro «Usar ubicación del local» / «Usar otra ubicación» (selector moderno, pin propio, switch sin mezclar coordenadas)
- [x] 12.4-C `6b1ed19` — productora new / edit con reglas modernas, precarga lat / lng, legacy compatible
- [x] 12.4-D `1f71cc6` — compatibilidad + HTTP 10/10
- [x] 12.4-E — 18 suites + DB, QA mobile 320–430, builds shared/api/web/scanner PASS
- [x] Push + deploy G12.3 + G12.4 (sin migrations; deploy G12)
- [ ] QA manual G12.4 post-deploy (lista en el cierre)

### G8.9 + G8.10 — Portal Gastro y Admin de cortesías

Cierre: [`V3_3_G8_9_G8_10_COURTESY_PORTAL_ADMIN_CLOSING.md`](../../audits/V3_3_G8_9_G8_10_COURTESY_PORTAL_ADMIN_CLOSING.md)

- [x] G8.9 portal — `ffbded3`: listado por local (`/gastro/descuentos?tipo=cortesias`, nav "Cortesías") con campaña, beneficio real, estado humano, audiencia congelada, retenidos/disponibles/usados/cancelados, vigencia y alta; badges Cortesía/Descuento; acciones según visibility + lifecycle + `createdByOrigin`; formulario "Solicitar cortesía" (pendiente de aprobación, nada se entrega antes); detalle con panel de campaña + métricas G8.8; Studio solo pendiente/activa; empty states; cross-profile (query key por local, fallback legacy por `eventId` sin filas de otro local)
- [x] G8.9 backend: `courtesyMetrics` en el listado (1 query batched), `courtesy` en el summary, owner **no** cancela cortesías creadas por ADMIN (403), operational metrics de cortesía sin `recentShortCodes`
- [x] G8.10 admin — `2682cf6`: cola de pendientes con badge + local/campaña/beneficio/destinatarios/vigencia/origen; review con requester, audiencia, retenidos y panel de acuerdo G5 al lado; approve/reject/cancel/redeliver según lifecycle; métricas en listado + filtro Todos/Descuentos/Cortesías; `qrToken`/`qrPayload` nunca expuestos para cortesía; `sendQrEmail` sigue bloqueado para `COURTESY_ONLY`; audit labels de cortesía (mismas acciones/ids); summary/status admin scoped por local de la ruta; legacy ACTIVE sin historia → graceful
- [x] Tests `test:gastro-courtesy-portal` (+ assert web) y `test:admin-gastro-courtesy` (75) + regresión courtesy/agreements/Studio/scanner/credit funding **PASS**; builds shared/api/web/scanner **PASS**; **sin migrations**
- [ ] DB integration — **NO EJECUTADO** (Prisma en memoria, Postgres local apagado)
- [ ] QA browser G8.9/G8.10 (checklist en cierre) — post-deploy
- Diferido: cancelar solicitud pendiente de **descuentos normales**; enforcement backend de "Studio solo pendiente/activa" (hoy solo UI; no había restricción real); `admin/gastronomicos/[profileId]/descuentos/[discountId]/page.tsx` ya superaba 400 líneas (deuda preexistente, ~600); G8.11 accounting (D1) — **resuelto en G8.11**

### G8.5 – G8.8 — Experiencia del cupón de cortesía (scanner, shortCode, Studio, emails)

Cierre: [`V3_3_G8_5_G8_8_COURTESY_COUPON_EXPERIENCE_CLOSING.md`](../../audits/V3_3_G8_5_G8_8_COURTESY_COUPON_EXPERIENCE_CLOSING.md)

- [x] G8.5 scanner: cortesía identificada (`kind`) con beneficio real (nunca `0%`), shortCode en el resultado; aislamiento A/B, retenidos/rechazados/cancelados/usados, master QR — `a8a3b78`
- [x] G8.6 shortCode: retry `P2002` (tx completa en cortesía), códigos legacy intactos — `5bf21d5`
- [x] G8.7 Studio: cortesía y descuento comparten editor/renderer; `discountValue` de cortesía = beneficio; fix de ruta web/API (`descuentos` vs `discuentos`) — `3a51c87`
- [x] G8.8 emails/notificaciones/métricas/cancelación — `bd77fce`: owner pendiente (sin QR) / aprobada (+ acuerdo CURRENT: valor por validación, moneda, canje, vigencia; **no persistido**) / rechazada (solo motivo ya guardado); mismo acuerdo en la aprobación de descuentos normales; email al destinatario con shortCode + vigencia + local; métricas `retained / available / delivered / used / cancelled`; owner cancela su solicitud `PENDING_REVIEW` (→ `CANCELLED`, claims `CANCELLED`, sin entrega, sin reactivación)
- [x] Tests `test:gastro-courtesy-scanner`, `test:gastro-short-code-retry`, `test:gastro-courtesy-studio`, `test:gastro-courtesy-emails` + hardening/lifecycle/approval/delivery/isolation + regresión (agreements, courtesy credit, settlement operations, discount template) **PASS**; builds shared/api/web/scanner **PASS**; **sin migrations**
- [ ] DB integration — **NO EJECUTADO** (Prisma en memoria)
- [ ] QA browser G8.5–G8.8 (checklist en cierre) — post-deploy
- Diferido: cancelar solicitud pendiente de **descuentos normales** (hoy solo cortesías); `GastroDiscountOperationalMetrics.claims` sigue contando todos los claims (incluye retenidos; desglosado con `retainedClaims`); no existe un estado distinto de `CANCELLED` para "retirada por el owner" (se distingue por la auditoría `pendingRequestWithdrawn`, sin inventar un estado nuevo); `sendQrEmail` admin y `audit-labels` quedan fuera de G8.8 (**resueltos en G8.10**)

### G8.3 + G8.4 — Aprobación, gate de acuerdo y entrega de cortesías

Cierre: [`V3_3_G8_3_G8_4_COURTESY_APPROVAL_DELIVERY_CLOSING.md`](../../audits/V3_3_G8_3_G8_4_COURTESY_APPROVAL_DELIVERY_CLOSING.md)

- [x] G8.3 owner ⇒ `PENDING_REVIEW` + claims retenidos (sin migration); ADMIN approve/reject en la cola existente; approve exige agreement CURRENT; admin-origin valida agreement y nace ACTIVE; reject cancela claims; legacy ACTIVE intacto
- [x] G8.4 entrega con plantilla `GASTRO_DISCOUNT_QR_COURTESY` y QR individual, idempotente, resiliente a fallos de email, `POST .../courtesy/redeliver`; `/me` y vista pública ocultan claims retenidos
- [x] Tests `test:gastro-courtesy-approval` + `test:gastro-courtesy-delivery` + hardening/lifecycle/isolation + regresión (agreements, courtesy credit, settlement, scanner) **PASS**
- [ ] DB integration — **NO EJECUTADO** (Prisma en memoria)
- [ ] QA browser G8.3/G8.4 (checklist en cierre) — post-deploy
- Diferido (**resuelto en G8.8**): notificaciones al owner pendiente/aprobada/rechazada y acuerdo en el email; owner puede cancelar solicitud pendiente; métricas separan retenidos
- Nota: `packages/shared/src/benefit-settlement-operations.assert.ts` aparece modificado (solo CRLF) y no es parte de este trabajo

### G8.1 + G8.2 — Hardening y lifecycle de cortesías

Cierre: [`V3_3_G8_1_G8_2_COURTESY_HARDENING_CLOSING.md`](../../audits/V3_3_G8_1_G8_2_COURTESY_HARDENING_CLOSING.md)

- [x] G8.1 selector de local respetado en `/gastro/descuentos/cortesia`, fix `coerce.boolean` (preview), `validFrom<=validTo`, guard `publicEventId` (admin), `createdByOrigin/UserId`, `visibility` + badge/filtro — `9c87348`
- [x] G8.2 cortesía **nunca** obtiene master QR (activación/reactivación/scanner), cancelada = terminal, cancelar ⇒ claims `CANCELLED` (misma tx; portal + admin), inmutable tras el envío, sin aviso "vencido", contadores solo `PUBLIC` — `d2143f7`
- [x] Tests `test:gastro-courtesy-hardening` (18) + `test:gastro-courtesy-lifecycle` (48) + asserts shared/web **PASS**; builds shared/api/web/scanner **PASS**; **sin migrations**
- [x] Hallazgos inciertos de G8.0 resueltos (PATCH legacy sombreado → guard defensivo; guard `publicEventId` confirmado y corregido)
- [ ] DB integration — **NO EJECUTADO** (tests con Prisma falso)
- [ ] QA browser G8.1/G8.2 (checklist en cierre) — post-deploy
- [x] G8.9 + G8.10 — completados (ver sección propia)
- [x] G8.11 — completado (ver sección propia)
- [x] G8.12 + G8.13 — **G8 COMPLETE** (ver sección propia). Sin push/deploy
- Pendiente (deferred, no blocker): reversa `DEBIT_COURTESY`; cancelar pendientes de descuentos normales; Studio lifecycle también en backend; página admin de detalle en 607 líneas; auditar allocations legacy en producción; QA manual; rails secundarios por falta de datos. (Elegibilidad D1 resuelta en G8.11; shortCode, Studio `0%` y typo de ruta `discuentos` ya resueltos en G8.6/G8.7)

---

## V3.3 — Mejoras funcionales y operativas

Checklist: [`Yo_Te_Invito_Checklist_V3_3_Funcional_Operativa.md`](../../dev/Yo_Te_Invito_Checklist_V3_3_Funcional_Operativa.md)  
Cierre Etapa 1: [`V3_3_STAGE_1_PUBLIC_MOBILE_CLOSING.md`](../../audits/V3_3_STAGE_1_PUBLIC_MOBILE_CLOSING.md)  
Cierre Etapa 2: [`V3_3_STAGE_2_USER_AVATAR_CLOSING.md`](../../audits/V3_3_STAGE_2_USER_AVATAR_CLOSING.md)  
Cierre Etapa 3: [`V3_3_STAGE_3_SCANNER_V3_CLOSING.md`](../../audits/V3_3_STAGE_3_SCANNER_V3_CLOSING.md)  
Cierre Etapa 4: [`V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING.md`](../../audits/V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING.md)  
Cierre Etapa 5: [`V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING.md`](../../audits/V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING.md)  
Cierre Etapa 6: [`V3_3_STAGE_6_QR_STUDIO_CLOSING.md`](../../audits/V3_3_STAGE_6_QR_STUDIO_CLOSING.md)  
Cierre Etapa 7: [`V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING.md`](../../audits/V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING.md)  
Cierre Etapa 8: [`V3_3_STAGE_8_CAMPAIGNS_CLOSING.md`](../../audits/V3_3_STAGE_8_CAMPAIGNS_CLOSING.md)  
Cierre Etapa 9: [`V3_3_STAGE_9_SETTLEMENTS_CLOSING.md`](../../audits/V3_3_STAGE_9_SETTLEMENTS_CLOSING.md)

### Etapa 0 — Auditoría

- [x] Auditoría funcional/operativa cerrada (`085923a`, `V3_3_FUNCTIONAL_OPERATIONS_DISCOVERY_AUDIT.md`)

### Etapa 1 — UX pública / mobile

**Implementación (código):**

- [x] Cards descuento → ficha gastro (`061e052`)
- [x] Nav mobile Home + Explore (`20a3b52`)
- [x] Modales centrados mobile (`3d0fa69`)
- [x] Scroll táctil galerías (`d6be6f2`)
- [x] Rails subcategoría ≥5, sin autoplay (`bbc8956`)
- [x] Jerarquía CTA gastro (`1ea1d56`)
- [x] OG metadata `/descuentos/[id]` (`67ebfe4`)
- [x] Copy público Actividades (`c2883b6`)
- [x] Doc cierre técnico (`b01c31f`)

**QA manual — pendiente:**

- [ ] Mobile 360 / 390 / 430 px — Home, Explore, Categorías, modales, swipe, discount→local, rails 4 vs 5, CTA gastro, Actividades
- [ ] Desktop — home, explore, landings, fichas gastro/descuento/rental/actividad
- [ ] Sharing — OG/WhatsApp/Facebook Debugger con URL desplegada
- [ ] Test `subcategoryRailThreshold.test.ts` — archivo preparado, **no ejecutado** (sin Vitest en web)

### Etapa 2 — Perfil usuario / Avatar

**Implementación (código):**

- [x] Auditoría contrato avatar (`4142d5e`, `V3_3_STAGE_2_AVATAR_AUDIT.md`)
- [x] Upload GCS scope `user` + validación HTTP(S) (`1bdb907`)
- [x] Persistencia `preferences.avatarUrl` + `readUserAvatarUrl()`
- [x] UI `/me/account` — `MeAccountAvatarSection` (`105696c`)
- [x] Navbar — `NavbarUserMenu` + `useMeAccount`
- [x] Reviews — `ReviewCard` + API `buildPublicReviewItem`
- [x] Perfil público `/users/[userId]`
- [x] Quitar avatar (`PATCH avatarUrl: null`)
- [x] Doc cierre técnico (`b56599b`)

**QA manual — pendiente (acumulado cierre global V3.3):**

- [ ] `/me/account` — upload, preview, reload, logout/login, quitar foto, error upload
- [ ] Navbar — avatar con/sin foto
- [ ] Review card — avatar autor
- [ ] `/users/[id]` — header avatar
- [ ] Mobile 360 / 390 / 430 px

**Deuda no bloqueante:**

- [ ] Orphan GCS de avatars reemplazados (sin lifecycle cleanup automático)
- [ ] Sin cropper avanzado (solo `object-fit: cover`)

### Etapa 3 — Scanner V3

**Implementación (código):**

- [x] Branding PWA Yo Te Invito Scanner (`b05bdff`)
- [x] Short code tickets — `shortTicketCode` manual (`476cad9`)
- [x] Short code Gastro — `GastroDiscountClaim.shortCode` (`476cad9`)
- [x] Resolución server-side + scope preservado (`476cad9`)
- [x] Cámara rápida — 1 target, target persistido, `?mode=camera` (`323dca8`)
- [x] Username auth — `User.username`, login identifier (`f4a5b4f`)
- [x] Legacy email login compatible (`f4a5b4f`)
- [x] Auth hardening — bypass verification solo `Role.SCANNER` (`198fc38`)
- [x] Builds shared/api/scanner/web PASS
- [x] Unit tests `test:scanner-manual-short-code`, `test:scanner-username-auth` PASS
- [x] Doc cierre técnico (`621c31a`)

**Pendiente integración / QA:**

- [ ] Migration deploy/smoke — `prisma migrate deploy` (Docker/PostgreSQL no disponible localmente 2026-08-31)
- [ ] Integration smoke — `smoke:v31-scanner-accounts`, `smoke:v31-scanner-scope`
- [ ] QA manual global V3.3 — PWA install, username, cámara, QR, short codes, legacy email, offline tickets

**Limitación conocida (no bug):**

- [x] Gastro short code **no** soporta offline — requiere conexión (documentado)

### Etapa 4 — Gastro Multi-local + Approval

**Implementación (código):**

- [x] Arquitectura multi-local — `GastroProfile` = unidad operativa (`612fd2d`)
- [x] `GastroOwnershipService` — listar, assert, resolve create (`f582517`)
- [x] API multi-local — `GET/POST /gastro/locations`, `GET/PATCH /gastro/local?profileId=` (`f582517`)
- [x] Portal — `GastroLocationsList`, `GastroLocationSelector`, `GastroActiveLocationContext` (`3d7481d`)
- [x] Crear local/propuesta — `/gastro/local/nuevo` + `copyFromProfileId` snapshot (`3d7481d`)
- [x] Approval workflow — PENDING registro + adicional; admin approve/reject (`d037b4c`)
- [x] Scope scanners/discounts/dashboard por `profileId` (`4135e41`)
- [x] Discount resource ownership por `discountId` → `gastroProfileId` (`ea79aa6`)
- [x] API build restored — `user-contact.util.ts`, nullable email (`ea79aa6`)
- [x] Builds shared/api/web/scanner PASS; `test:gastro-multi-local` PASS; `prisma validate` PASS
- [x] Doc cierre técnico (`6b0a96b`, actualizado pre-cierre)

**Pendiente integración / QA:**

- [x] Notificaciones local aprobado/rechazado — **A9 cerrado en Etapa 5** (`a18d298`)
- [ ] DB smoke / migraciones ejecutadas (sin Docker/PostgreSQL local)
- [ ] QA manual global V3.3 — multi-local, approval, copy/snapshot, descuentos por local, scanner picker

**Deuda no bloqueante:**

- [ ] `ScannerAccountsService.getManagedGastroProfileIds` — duplica lógica ownership

### Etapa 5 — Descuentos Gastro V3

**Implementación (código):**

- [x] **A1** — publicado + `pendingUpdate`; no baja `ACTIVE` (`cb1dbaf`, `a2f308d`)
- [x] **A1** — `type`/`value` materiales (`c91c205`)
- [x] Approve/reject pending edit; claims/QR/shortCode preservados
- [x] **A8 core** — `GastroDiscountExpiryService` + notificación `GASTRO_DISCOUNT_EXPIRED` + dedupe
- [x] **A24** — soft archive `archivedAt`; UI Gastro/Admin (Activos / Pendientes / Vencidos / Archivados)
- [x] **C1** — `POST /admin/gastronomicos/:profileId/descuentos`; `createdByOrigin` / `createdByUserId`
- [x] **A9** discount lifecycle + GastroProfile approve/reject (`a18d298`)
- [x] Builds shared/api/web/scanner PASS; `prisma validate` PASS
- [x] Tests unit/static PASS (`test:gastro-discount-expiry`, `qr`, `pending-edit`, `edit-moderation`, `archive`, `origin`, `lifecycle-notifications`, `gastro-multi-local`)
- [x] Doc cierre técnico (`692f454` + hardening `c91c205`)

**Pendiente integración / QA (conservar):**

- [ ] DB smoke — PostgreSQL/Docker no disponible; migración `20260831140000_gastro_discount_v3_lifecycle`
- [ ] Scanner integration — `test:gastro-discount-scan` **NO EJECUTADO**
- [ ] QA manual global V3.3 — create discount, material edit, non-material/lifecycle, pending visible, admin compare current/proposed, approve/reject edit, claims/QR/shortCode previos, scanner, expiry, archive/unarchive, admin create on-behalf, multi-local target, notifications, nullable email, mobile, desktop
- [x] Admin expired discounts digest — **implementado Etapa 8** (`AdminExpiredBenefitsDigestService`, cron 08:20 AR)

### Etapa 6 — QR Studio

**Implementación (código):**

- [x] Auditoría Ticket Canvas / diseño QR (`4f3b07f`, `V3_3_STAGE_6_QR_STUDIO_AUDIT.md`)
- [x] Primitivos visuales shared (sin romper `TicketTemplate`) (`c228827`)
- [x] Persistencia `GastroDiscountTemplate` 1:0..1 + API GET/PUT/DELETE (`19bc163`)
- [x] `DiscountTemplateRenderer` + fallback `GastroDiscountQrCard` (`214e4d9`)
- [x] QR Studio UI `/gastro/descuentos/[id]/qr-studio` + CTA Diseñar QR (`409da5e`)
- [x] Integración `/me/descuentos` + reclamo público (`47a9357`)
- [x] Presets Clásico/Minimal/Premium/Promoción + preview Admin (`feb6d1b`)
- [x] Canonical hardening — QR + `discountValue` + `discountTitle` + `shortCode` visibles (`de4e07d`)
- [x] Builds shared/api/web/scanner PASS; `prisma validate` PASS; `test:ticket-template-schema` PASS
- [x] Doc cierre técnico (`b3a0905` + hardening `de4e07d`)

**Pendiente integración / QA (conservar):**

- [ ] DB smoke — PostgreSQL/Docker no disponible; migración `20260831150000_gastro_discount_visual_template`
- [ ] Scanner integration — `test:gastro-discount-scan` **NO EJECUTADO**
- [ ] QA manual global V3.3 — crear diseño, guardar, reload, editar, reset, presets, background, logo, texto libre, discountTitle/value/vigencia, shortCode, QR, claim viejo/nuevo, fallback, template inválido, print browser, scanner físico, mobile preview, multi-local, cross-profile, admin preview

**Deuda no bloqueante (no bugs):**

- [ ] Copy template desde otro descuento del mismo perfil
- [ ] PNG/PDF server-side export (print browser sí)
- [ ] Admin full editor UI (preview + API PUT/DELETE sí)
- [ ] Emails de claim sin template visual
- [ ] Autosave / template version history

### Etapa 7 — Actividades + Cupones QR

**Implementación (código) — Etapa 7 implementada; DB smoke / Scanner DB integration / QA global pendientes.**

- [x] Dominio vertical `ActivityCoupon` ≠ `GastroDiscount` (no `GenericCoupon`) (`8331c77`)
- [x] Shared coupon primitives (QR payload, short-code, benefit, calendario, KPIs) (`beaf71d`)
- [x] Claim + QR `yti:activity-coupon:v1:` + short code `XXX-XXX` (`0529749`)
- [x] Scanner dispatch `POST /scanner/activity-coupons/validate` (`ddcf7df`)
- [x] Scanner ownership/scope operator-wide + hardening (`a494274`, `canScannerAccessActivityCoupon`)
- [x] Public UX `/excursiones/[id]` + `/excursiones/cupones/*` (`ab56505`)
- [x] `/me/descuentos` bloque Actividades
- [x] Metrics issued/used/unused/validations/use rate (`2e704cf`)
- [x] Claim notifications EMAIL `ACTIVITY_COUPON_QR` + IN_APP `ACTIVITY_COUPON_CLAIMED`
- [x] Builds shared/api/web/scanner PASS; `prisma validate` PASS
- [x] Tests `test:activity-coupon-domain|ownership|claim|qr|metrics|scan` PASS (`scan` = dispatch/unit ≠ DB)
- [x] Doc cierre técnico (`fad396b` + hardening `a494274`)

**Pendiente integración / QA (conservar — no marcan la etapa incompleta):**

- [x] DB migration/smoke — aplicadas en local 2026-10-22 (`migrate deploy`); prod aún pendiente según entorno
- [ ] Scanner DB integration — **NO EJECUTADO** (PostgreSQL no disponible). No convertir `test:activity-coupon-scan` PASS en integración DB.
- [ ] QA manual global V3.3 — crear cupón, editar, archive, publicar, claim, claim duplicado, QR, short code, scanner QR, scanner manual, scanner otro operador, expired, already used, metrics, `/me`, public Activity, mobile

**Deuda producto futura (no bugs de Etapa 7):**

- [ ] Custom QR Studio Activity (`ActivityCouponTemplate`) — diferido; V1 = `ActivityCouponQrCard`
- [ ] Operator self-service / memberships / pending-edit operador → admin
- [ ] Occurrence / salida / turno scoping (hoy operator-wide + Event completo; sin FK a `EventOccurrence`)
- [ ] Reserva, pasajero, cupo, multi-use, eligibility avanzada, settlement, campaign distribution
- [ ] Scanner per Event / Occurrence

### Etapa 8 — Campañas Email / WhatsApp

**Implementación (código) — Etapa 8 cerrada funcionalmente; DB smoke / Redis / SMTP live / QA global pendientes.**

- [x] Auditoría arquitectura transactional vs marketing (`9b4b7b5`, `V3_3_STAGE_8_CAMPAIGNS_AUDIT.md`)
- [x] `UserMarketingPreference` + consent por canal (`1858ec6`)
- [x] Unsubscribe token 64 hex; `GET` read-only; `POST` idempotente; `/baja-promos` (`1858ec6` + hardening `39a8a0b`)
- [x] `/me/account` → Comunicaciones (`MeAccountCommunicationsSection`)
- [x] Dominio `AdminCampaign` + `AdminCampaignDelivery` (`6bb50b4`)
- [x] Email delivery BullMQ `campaign-emails` + worker revalidation (`cb2d206`)
- [x] Admin UI `/admin/campanas/*` (`7478074`)
- [x] WhatsApp provider-ready — `canSendWhatsAppCampaign()` false (`d29b6bd`)
- [x] Digest operativo vencidos — cron 08:20 AR + idempotencia diaria (`96991c1` + hardening `39a8a0b`)
- [x] Hardening lifecycle — cancel guard, GET unsubscribe read-only, digest TZ AR (`39a8a0b`)
- [x] Builds shared/api/web/scanner PASS; `prisma validate` PASS
- [x] Tests PASS: `test:marketing-preferences`, `test:admin-campaign-domain`, `test:admin-campaign-delivery`, `test:admin-expired-benefits-digest`
- [x] Doc cierre técnico (`e39bef4` + hardening `39a8a0b`)

**Pendiente integración / QA (conservar):**

- [x] DB smoke — aplicadas en local 2026-10-22 (`migrate deploy`); prod pendiente según entorno
- [ ] Redis integration — worker `campaign-emails` end-to-end **NO EJECUTADO**
- [ ] SMTP live smoke — campaña masiva real **NO EJECUTADO** (a propósito)
- [ ] QA manual global V3.3 — opt-in/out, unsubscribe GET/POST, re-subscribe, draft, content picker, segment, preview, send, cancel mid-flight, results, WhatsApp disabled, Admin mobile

**Deuda no bloqueante:**

- [ ] `CAMPAIGN_COMPLETED` audit desde worker (requiere actorId real)
- [ ] Admin test-send campaña
- [ ] Custom campaign image GCS
- [ ] WhatsApp provider adapter (Meta/Twilio/BSP)

### Etapa 9 — Liquidaciones, Transferencias y Canjes

**Implementación (código) — Etapa 9 cerrada funcionalmente; migration apply / DB integration / concurrency / QA global pendientes.**

- [x] Auditoría arquitectura settlements (`a57df1e`, `V3_3_STAGE_9_SETTLEMENTS_AUDIT.md`)
- [x] Commercial agreements Gastro/Activity (`b2d975b`)
- [x] Settlement domain generate/refresh/allocate/close (`f6d1099`)
- [x] CASH transfers manuales + reversals (`2d8b83a`)
- [x] Courtesy credit ledger append-only (`9bf83aa`)
- [x] Gastro courtesy funding ADMIN (`4d33c31`)
- [x] Admin UI liquidaciones (`584c590`)
- [x] Reporting monthly/partners/integrity/settlement audit (`25548ab`)
- [x] Hardening deep delete, orphan integrity, allocate Serializable (`b920553`)
- [x] Builds shared/api/web/scanner PASS; `prisma validate` PASS
- [x] Tests PASS: `test:benefit-commercial-agreements`, `test:benefit-settlement-domain`, `test:benefit-settlement-transfers`, `test:courtesy-credit-ledger`, `test:gastro-courtesy-credit-funding`, `test:benefit-settlement-reporting`, `test:benefit-settlement-hardening`, `test:benefit-settlement-admin-ui`
- [x] Gastro/Activity QR/scanner regression unit PASS
- [x] Doc cierre técnico (`V3_3_STAGE_9_SETTLEMENTS_CLOSING.md`)

**Pendiente integración / QA (conservar):**

- [x] Migration apply — locales 2026-10-22 (`20260901120000`…`20260901200000` + gastro G3/G4); prod pendiente
- [ ] DB integration / concurrency smoke — double allocation, transfer overpayment, BARTER materialization, courtesy overspend **NO EJECUTADO**
- [ ] Scripts DB — `benefit-settlements:materialize-barter-credits`, `benefit-settlements:audit-integrity` **NO EJECUTADO**
- [ ] QA manual global V3.3 — agreements, generate, CASH/BARTER allocate, partial/full transfer, reversal, ledger, funding, insufficient balance, reporting, integrity, Activity credit, responsive Admin

**Deuda real (no bugs):**

- [ ] Activity courtesy credit consumption
- [ ] Private transfer proof storage (`proofUrl` preparado; GCS público no apto)
- [ ] CSV export reporting
- [ ] Partner portal liquidaciones
- [ ] Auto-refund Gastro courtesy al cancelar (V1: reversal manual)
- [ ] Late validation adjustment flow (settlement CLOSED)
- [ ] `cleanup-content.ts` dev script — sin guard allocations (no prod)

---

## Resumen operativo — Hotfixes V3.2 (2026-08)

### COMPLETADO (código en rama, pusheado)

- [x] **Caché HTML pública** — `15f2776`; `force-dynamic` + headers no-store; doc `V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md`
- [x] **Category availability por rol** — `b8dc571`; Event: `ADMIN` + `PRODUCER_OWNER`/`PRODUCER_STAFF`; Gastro: `ADMIN` + `GASTRO_OWNER`; doc `V3_2_SLICE_10_COMING_SOON_CLOSING.md`
- [x] **Auth resend verificación** — `ff6f8e0`; `POST /auth/resend-verification-email`; UX Login; doc `AUTH_EMAIL_VERIFICATION_RESEND_CLOSING.md`
- [x] **Horarios gastro overnight** — `920c5d7`; `20:00→00:00` válido; error bajo horarios; test `test:opening-hours`; doc `V3_2_HOTFIX_GASTRO_OVERNIGHT_HOURS_CLOSING.md`
- [x] **Docs/context refresh** — handoff + contextos alineados con hotfixes

### PENDIENTE (QA / Deploy)

- [ ] Deploy VPS commits `15f2776`…`920c5d7` si no están en prod
- [ ] QA prod cache: `curl -I` `/home`, `/explore`, `/categoria/rental` — sin `s-maxage=31536000`
- [ ] QA prod roles: `USER` ve Próximamente Event/Gastro; `PRODUCER_OWNER` preview event; `GASTRO_OWNER` preview gastro
- [ ] QA prod auth: registro → token vence → login → reenvío → verify → login
- [ ] QA prod gastro horarios: guardar `12:00–16:00` + `20:00–00:00`; error no en Provincia
- [ ] V3.2 QA manual browser (checklist + `V3_2_QA_CLOSING.md`)

### BLOQUEADO

- [ ] Ticketera real — nueva pasarela TBD (Getnet abandonado como implementación activa)
- [ ] Registro comercial completo — publicar `producer_terms`, `gastro_terms`, etc. en `/admin/legales` (DRAFT bloquea)

### DEUDA TÉCNICA

- [ ] Rate limit auth resend in-memory (reset al restart API) — suficiente por ahora
- [ ] Budget alerts GCP, CDN fase 2, migración data-URL legacy

---

## Jornada 2026-06-15 — cierre documental

Rama: `feat/v1-s03-api-foundation` · últimos commits relevantes: `be4dbdd`–`16b1504` (ticketera Próximamente + mensajes email/spam) … `772a227` (footer refresh) … `5353ae2` (GEO address hotfix).

### Scanner — cerrado funcionalmente por ahora

> QA extendida en evento real/mobile opcional.

- [x] Login scanner + menú operativo (`0ad9564`)
- [x] PDF entradas — fix `pdfkit_1.default is not a constructor` (import CJS) (`ea09816`, `12058e1`)
- [x] Carga de target sin depender de `GET /public/events/:id` — usa `GET /scanner/scan-targets`
- [x] Selector: ocultar eventos pasados/vencidos (corte 1 AM local AR) (`12058e1`)
- [x] Flujo manual: cada escaneo inicia con botón, no loop automático (`8bf56a3`)
- [x] Modal resultado de escaneo (`d7dc305`); sin auto-cierre (`cbc4866`)
- [x] Pantalla dividida: configuración vs escaneo operativo (`cbc4866`)
- [x] Listado entradas + estado + hora de escaneo (`b22b5ef`)
- [x] Validación contra fecha/función seleccionada (`0317a17`)
- [x] Portal gastro scanners — fix `parentProfileId` al crear usuario (`84707cd`)
- [ ] QA manual puerta real (móvil, offline, multi-fecha, gastro QR)

Etapas base: `V3_1_STAGE_5_CLOSING.md`, `V3_1_STAGE_6_SCANNER_OFFLINE_CLOSING.md`.

### Multi-fecha / ticket types — corregido

- [x] Backend exige `occurrenceId` en eventos multi-fecha al crear ticket type
- [x] Frontend `TicketTypesEditor` — selector obligatorio de fecha + payload con `occurrenceId` (`ea9c2d7`)
- [ ] QA manual: crear tanda en evento multi-fecha desde productora

### Banners editoriales — observación abierta / QA prod

**Regla de producto:** banner editorial = bloque complementario; publicaciones reales = contenido principal; un banner nunca debe reemplazar publicaciones.

- [x] Fix código: playlist unificada editorial + publicaciones (`d48741c`–`ae971ba`)
- [x] Doc cierre técnico: `V3_1_STAGE_16_BANNERS_RENDERING_CLOSING.md`
- [ ] **QA manual prod:** crear banner admin y verificar que Home/categorías siguen mostrando publicaciones
- [ ] Si persiste en prod tras deploy: retomar render en `CategoryHeroBanner` / `useCategoryHeroBanner`

### Ciudad / Navbar / Explore — implementado, validar

**Decisión:** sacar filtro ciudad del navbar; concentrar en Explore.

- [x] Navbar sin selector ciudad (`fda9bc6`)
- [x] `ExploreCityFilter` — labels legibles, dedupe, `?city=`, limpiar filtro
- [x] Doc: `V3_1_STAGE_16_EXPLORE_CITY_FILTER_CLOSING.md`, `V3_1_STAGE_16_BANNERS_CITY_FILTER_CLOSING.md`
- [ ] QA manual: filtrar por ciudad en `/explore` y verificar resultados reales
- [ ] Normalización ciudad en listados API si quedan inconsistencias

### GEO / Maps — etapa Georef completada (código 2026-06-23)

- [x] `POST /geo/resolve-address` + `GeoService`
- [x] `GET /geo/provinces` + `GET /geo/localities` + `GeoRefService`
- [x] `AddressMapPicker` + formularios con provincia/ciudad Georef
- [x] Localidad manual («No encuentro mi localidad»)
- [x] Dirección compuesta solo para geocoding (no sobrescribe `address`)
- [x] Fichas públicas sin duplicar ubicación
- [x] Docs: `GEO_MAPS_STAGE_AUDIT.md`, `GEO_MAPS_STAGE_CLOSING.md`

### GEO / Maps — hotfix post-deploy (2026-06-23)

- [x] Dedupe localidades por nombre normalizado (backend + frontend)
- [x] Fallback local solo si Georef falla o devuelve vacío
- [x] Mapa/pin se actualiza tras `resolve-address` (`mapEpoch` + `panTo`)
- [x] Hotfix GEO — address input en geocoding: calle/altura incluida en query `{address}, {city}, {province}, Argentina` (`5353ae2`)
- [x] QA manual producción: Quime 695 / Mitre 250 en Bariloche

### Footer público — refresh layout (2026-06-23) — UX cerrado

- [x] Rediseño pie público dark premium (`772a227`) — bloques marca, Instagram highlight, contacto, legales inline, crédito desarrollador
- [x] Assets marca footer: `logo.png`, `logo_2.png` (intro); audio intro removido (`light_saber*.mp3`)
- [x] Config simplificada: `footerPublicConfig.ts`, `footerPublicContact.ts`, `footerSocialUtils.ts`
- [x] Datos reales Instagram/contacto/desarrollador en prod (post-bloque)
- [x] QA mobile y rutas públicas (home, explore, categorías, fichas, legal) — cerrado

### Branding web — favicon, intro, share OG (2026-06-23)

- [x] Intro splash: logo ~70% tamaño; sin sonido; asset `logo_2.png` solo en animación (`88e7bb7`)
- [x] Favicon/iconos: metadata + manifest → `/brand/logo.png` (`3fafa18`; sin rutas dinámicas `/icon`)
- [x] Share OG/Twitter: asset versionado `/brand/og-logo3-black-v2.png` (logo 3, fondo negro, composición más compacta)
- [x] `/home` alineado con misma OG image que raíz (`ef6ef4b`)
- [x] Constantes: `lib/seo/brandAssets.ts`, `ogShareImage.tsx`, `scripts/generate-og-share.mjs`
- [x] QA manual share WhatsApp post-deploy (Facebook Debugger / preview OK en prod)

### GEO / Maps — pendientes operativos — cerrado prod 2026-06-23

- [x] Configurar `GOOGLE_GEOCODING_API_KEY` en VPS
- [x] Confirmar restricciones IP en Google Cloud
- [x] `prisma migrate deploy` (`GEO_ADDRESS_RESOLVED` audit) en prod
- [x] QA producción post-deploy: «Ubicar en el mapa» en eventos, gastro, rentals, excursiones

### GEO / Maps — mejoras futuras

- [ ] Evaluar migración a `AdvancedMarkerElement`
- [ ] Evaluar cache persistente de Georef si hiciera falta

### Gastro descuentos / cortesías / QR V2 — código cerrado 2026-06-23

- [x] Modelo `GastroCourtesyCampaign` + claims extendidos (`601c7e4`)
- [x] Cortesías por email manual + seguidores (`35d7fa8`)
- [x] Email QR solicitud web + cortesía (`e8ecfbb`, Slice 3 V2)
- [x] `/me/descuentos` — `GastroDiscountQrCard` (Slice 4 V2); **Etapa 6:** `GastroDiscountVisualCoupon` + fallback al card estándar
- [x] Validación scanner: vencimiento inclusivo, uso único (Slice 2 V2); **V2.2:** sin límite diario por cuenta/email
- [x] Util `gastro-discount-expiry.ts` (Slice 1 V2)
- [x] Doc: `GASTRO_DISCOUNTS_QR_COURTESY_CLOSING.md`, **`GASTRO_QR_COURTESIES_AUDIT.md`**
- [x] **V2.1:** descuentos recurrentes semanales (`validityMode`, `validWeekday`, migración `20260625120000`)
- [x] **V2.1:** scanner `NOT_VALID_TODAY`; admin KPI cupones escaneados; emails cortesía con diagnóstico + link fallback
- [x] **V2.2:** sin límite diario; detalle por descuento (`GET .../summary`); activar/desactivar (`PATCH .../status`); edición desde panel gastro; métricas + estado email por claim en detalle
- [x] **Hotfix Fecha/Rango (2026-06-23):** formulario `validFrom`/`validTo`; normalización AR; scanner/me/público alineados; legacy `discountDate` en lectura
- [ ] Deploy VPS + migración `20260615120000_gastro_courtesy_discount_claims` (si no aplicada)
- [ ] Deploy VPS + migración `20260625120000_gastro_discount_weekly_recurrence`
- [ ] QA manual staging/prod — `Yo_Te_Invito_Checklist_Unificada_Depurada.md` §3.1

### Admin Deep Delete (2026-06-23)

- [x] Auditoría `ADMIN_DEEP_DELETE_AUDIT.md`
- [x] Preflight + delete transaccional (`GET/DELETE /admin/deep-delete/:entityType/:entityId`)
- [x] Modal de impacto + integración en usuarios, gastro, eventos, rentals, excursiones, productoras
- [ ] QA manual staging (usuario con eventos, local con descuentos, productora con tickets)
- [ ] Deploy VPS + migración `20260623140000_admin_deep_delete_audit_actions`

### Hard delete Admin — sustituido por Deep Delete (2026-06-23)

- [x] Deep delete con preflight de impacto reemplaza hard-delete ciego en pantallas admin principales
- [x] Delete seguro de usuarios (`/admin/users/:id/delete-preflight`) se mantiene para cuentas limpias

### Getnet — sin cerrar pagos productivos

- [x] Web Checkout redirect integrado; webhook portal configurado
- [x] Fix payload `payment.result.status` (`ed0cc3e`)
- [ ] Deploy VPS con `ed0cc3e` + re-prueba pago mínimo
- [ ] Confirmar `Authorized` → tickets automáticos
- [ ] Handoff: `NEXT_CHAT_GETNET_WEBCHECKOUT_HANDOFF.md`

### Prioridad próxima sesión

1. QA banners editoriales en prod (o fix si persiste)
2. QA filtro ciudad Explore
3. QA gastro QR V2 (§3.1 checklist) + deploy si falta migración
4. Hard delete seguro (cuando corresponda)
5. Nueva pasarela de pagos — definir proveedor y reactivar ticketera

### Etapa UX operativa — Ticketera Próximamente + mensajes email/spam (2026-06-23)

- [x] Ticketera temporalmente deshabilitada para usuarios (`TICKETING_CREATION_ENABLED = false`).
- [x] Opción “con ticketera” muestra Próximamente en selector de modo productora.
- [x] Guard en `/producer/events/new?mode=ticketed` — panel informativo + CTA publicitaria.
- [x] Publicación publicitaria queda operativa (flujo `PUBLICITY_ONLY` sin cambios).
- [x] Mensaje post-registro avisa revisar email y spam (portal `?registered=1` + login `?registered=1`).
- [x] Mensaje post-solicitud QR/descuento avisa revisar email y spam (`/descuentos/reclamo`, formulario solicitud).
- [ ] QA manual ticketera Próximamente (mobile, productora, URL directa).
- [ ] QA manual mensajes email/spam (registro + QR, mobile).
- [ ] Nueva pasarela de pagos — definir proveedor y reactivar ticketera.

### Hotfix registro legal SIGNUP (2026-06-23)

- [x] Se corrigió el uso incorrecto de `/me/legal/requirements` durante registro post-signIn.
- [x] El wizard de registro usa `/public/legal/requirements` para listar documentos SIGNUP (sin auth).
- [x] La aceptación legal se persiste en `POST /auth/register` (`signupLegalAcceptance`); sin verificación `/me` inmediata.
- [x] El aviso email/spam se mantiene visible en retry legal si queda aceptación pendiente.
- [ ] QA manual registro productora/comprador sin 401 en DevTools.

### Registro — confirmación de email obligatoria (2026-06-23)

- [x] El registro ya no inicia sesión automáticamente — redirect a `/login?registered=1&verifyEmail=1`.
- [x] `POST /auth/register` no devuelve JWT hasta verificar email (`emailVerificationRequired: true`).
- [x] Login bloquea usuarios con `emailVerified` null (`EMAIL_NOT_VERIFIED`), excepto usuario maestro.
- [x] Template `AUTH_VERIFY_EMAIL` con subject, preview, cuerpo y CTA válidos (`getAppUrl()` para link).
- [x] Login muestra mensaje claro si el email no está verificado.
- [x] Reenvío manual de email de confirmación desde login (`POST /auth/resend-verification-email`, `AUTH_EMAIL_VERIFICATION_RESEND_CLOSING.md`, commit `ff6f8e0`)
- [ ] QA manual: registro → email → verificar → login
- [ ] QA manual: token vencido → login `EMAIL_NOT_VERIFIED` → reenvío → verify → login

### Hotfix registro por perfil comercial (2026-06-24)

**Commits:** `2847978`, `e4f9f1f` — rol en registro + redirect por portal.

- [x] `POST /auth/register` asigna rol según `profileType` (`mapSignupProfileTypeToRole`: `PRODUCER` → `PRODUCER_OWNER`).
- [x] Rechaza `profileData` sin `profileType` comercial (no cae silenciosamente a `USER`).
- [x] `POST /auth/login` resuelve rol efectivo si hay membresía comercial activa con `role=USER` (cuentas previas al fix).
- [x] Redirect post-login usa `rolePortalHome` (`PRODUCER_OWNER` → `/producer`).
- [x] Smoke: `pnpm --filter api run smoke:auth-register-role`.
- [ ] Deploy VPS + QA manual: registro productora → verify email → login → `/producer`.
- [ ] Corregir manualmente en DB cuentas de prueba creadas antes del deploy (`UPDATE "User" SET role='PRODUCER_OWNER' WHERE …`).

### Hotfix legal signup por perfil (2026-06-24)

**Commit:** `b7be41d` — términos comerciales obligatorios en SIGNUP antes de crear usuario.

- [x] Matriz legal: `producer_terms`, `gastro_terms`, `hotel_terms`, `referrer_terms` → `isRequiredForSignup=true`; ya no `PORTAL_ACCESS` (evita pedirlos post-registro).
- [x] `GET /public/legal/requirements?context=SIGNUP&profileType=` incluye términos del perfil.
- [x] `RegisterWizard` muestra todos los documentos requeridos + copy por perfil.
- [x] `POST /auth/register` valida server-side (`assertSignupAcceptanceComplete`, `LEGAL_ACCEPTANCE_REQUIRED`).
- [x] Migración `20260624140000_commercial_profile_signup_legal`.
- [x] `test-legal-documents` valida SIGNUP PRODUCER (`terms_general`, `privacy_policy`, `producer_terms`).
- [ ] Deploy VPS: `prisma migrate deploy` + rebuild.
- [ ] Publicar términos comerciales en `/admin/legales` (DRAFT → registro comercial bloqueado con `canProceed=false`).
- [ ] QA manual: productora acepta 3 docs en wizard → crea cuenta → login → `/producer` sin retry/banner de términos comerciales.

### Hotfix roles operativos (2026-06-23)

**Commits:** `fix(gastro): hide establishment selector for gastro users`, `fix(scanner): mark created scanner users as verified`.

- [x] **Gastro contenido:** `GASTRO_OWNER` ya no ve selector global de establecimientos en `/gastro/contenido`; trabaja sobre su `publicEventId` con etiqueta informativa. `ADMIN` conserva selector.
- [x] Backend gastro content: ownership ya validado en `GastroContentService.resolveProfileForEvent` (sin cambios).
- [x] **Scanner:** usuarios `SCANNER` creados desde panel autorizado nacen con `emailVerified` seteado; pueden iniciar sesión sin flujo público de verificación.
- [x] Copy creación scanner: toast indica que ya puede iniciar sesión en la app scanner.
- [ ] QA manual GASTRO: `/gastro/contenido` sin select ajeno; crear/editar contenido del propio local.
- [ ] QA manual ADMIN: selector de establecimientos operativo en contenido editorial.
- [ ] QA manual scanner: crear desde productora/gastro → login PWA sin `EMAIL_NOT_VERIFIED`.

### Hotfix Admin/Gastro/Scanner operativo (2026-06-23)

**Doc:** `docs/audits/ADMIN_GASTRO_SCANNER_HOTFIX_AUDIT.md`

- [x] Scanner descuentos: claims válidos con parent `APPROVED`/`ACTIVE` (no más falso `INACTIVE`).
- [x] Dashboard admin: borradores eventos + descuentos gastro pendientes.
- [x] Gastro admin: múltiples subcategorías (`EventSubcategory`) + tags existentes.
- [x] Excursiones admin: mensaje claro si JWT expiró; sanitización horarios al crear operador.
- [x] Horarios gastro: sanitización `sanitizeRentalOpeningHours` evita payload inválido.
- [ ] QA manual staging/prod (ver audit §QA).

### Registro V2 — pendiente operativo unificado (post-hotfixes)

- [ ] Deploy en VPS de commits `e4f9f1f` + `b7be41d` (y `2847978` si no estaba).
- [ ] Migración `20260624140000_commercial_profile_signup_legal`.
- [ ] Publicar en admin: `producer_terms`, `gastro_terms`, `hotel_terms`, `referrer_terms` (además de generales ya publicados).
- [ ] QA end-to-end por perfil: USER (2 docs), PRODUCER/GASTRO/HOTEL/REFERRER (3 docs) → rol correcto → portal correcto.

---

> Checklist V2 § Google Cloud · § GSC/SEO · Runbooks: [`GOOGLE_CLOUD_RUNBOOK.md`](../../deploy/GOOGLE_CLOUD_RUNBOOK.md) · [`GCS_STORAGE_STRATEGY.md`](../../deploy/GCS_STORAGE_STRATEGY.md) · [`SEARCH_CONSOLE_SEO_RUNBOOK.md`](../../deploy/SEARCH_CONSOLE_SEO_RUNBOOK.md) · Auditorías: [`MAPS_LOCATION_AUDIT.md`](../../audits/MAPS_LOCATION_AUDIT.md) · [`SEO_TECHNICAL_AUDIT.md`](../../audits/SEO_TECHNICAL_AUDIT.md)

- [x] Proyecto GCP `yoteinvito-1721413433327` + billing + colaborador técnico
- [x] Maps APIs + key restringida + `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` en prod
- [x] GCS bucket privado `yti-prod-storage` + backups PG (timer 03:30, restore drill, lifecycle 30d)
- [x] GCS bucket público `yti-prod-public-assets` + CORS + `POST /uploads/public-image` + ownership + smokes PASS
- [x] Formularios GCS: rentals, admin eventos/excursiones, productora, gastro, hotel
- [x] SEO técnico base: `robots.txt`, `sitemap.xml`, metadata, JSON-LD, portales privados en robots
- [x] GSC: propiedad `yoteinvito.club` verificada + sitemap enviado
- [x] Maps prod: autocomplete, fallback manual, persistencia placeId/province, Ver ubicación, migración Prisma, JSON-LD local

**Pendientes no bloqueantes (ops):**

- [ ] Budget alerts GCP (50% / 80% / 100%)
- [ ] `storage:audit-data-urls` read-only en prod
- [ ] Migración data-URL legacy por lotes (post-backup)
- [ ] `storage:audit-orphans` read-only + cleanup huérfanos tras revisión manual
- [ ] CDN `cdn.yoteinvito.club` (fase 2)
- [ ] Signed URLs ampliadas para `private/*`
- [ ] GSC: procesamiento sitemap, cobertura, CWV con tráfico, Rich Results Test
- [ ] Backfill Maps legacy; productoras sede exacta (si se decide); unificar `ARGENTINA_PROVINCES`

---

## Perfiles y registro (2026-05)

- [x] Auditar flujo actual de registro con elección de perfil — `docs/audits/REGISTER_ONBOARDING_AUDIT.md` (Slice 1, 2026-05-24)
- [x] Matriz definitiva de campos por tipo de perfil — `docs/onboarding/PROFILE_FIELDS_MATRIX.md` (Slice 2, 2026-05-24; decisión Rental: no wizard V2)
- [x] Registro/onboarding Slice 3: schemas register/apply unificados por perfil — `docs/onboarding/REGISTER_SCHEMA_ALIGNMENT.md` (2026-05-24)
- [x] Registro/onboarding Slice 4: hardening legal signup — `docs/onboarding/LEGAL_SIGNUP_HARDENING.md` (2026-05-24)
- [x] Registro/onboarding Slice 5: wizard base + comprador — `docs/onboarding/REGISTER_BUYER_WIZARD_BASE.md` (2026-05-24)
- [x] Registro/onboarding Slice 6: formulario productora — `docs/onboarding/REGISTER_PRODUCER_FORM.md` (2026-05-24)
- [x] Registro/onboarding Slice 7: formulario gastronómico — `docs/onboarding/REGISTER_GASTRO_FORM.md` (2026-05-24)
- [x] Registro/onboarding Slice 8: rental sin signup V2 — `docs/onboarding/REGISTER_RENTAL_DECISION.md` (2026-05-24)
- [x] Registro/onboarding Slice 9: formulario hotel — `docs/onboarding/REGISTER_HOTEL_FORM.md` (2026-05-24)
- [x] Registro con elección de perfil + formulario específico (`POST /auth/register` con `profileType` / `profileData`)
- [x] Perfiles comerciales activos al crear (sin cola admin de perfiles)
- [x] Admin: ocultar «Perfiles pendientes» (`/admin/perfiles` redirige a `/admin`)
- [x] Script test user: `pnpm --filter api run user:restore-master` (`felipe.e.salom@gmail.com`) — rol `ADMIN` + memberships portales; **cerrar sesión y volver a entrar** para refrescar JWT
- [x] Portal `/admin/*` protegido en web (`ProfileProtectedLayout`, rol `ADMIN`); post-login y URL directa (`/profiles` deprecado como selector — redirect por rol, V3.1 Etapa 1)
- [x] **Navbar V2** (2026-05): responsive, drawer mobile, ciudad, carro, portales, a11y, smoke — checklist V2 § Navbar cerrado
- [ ] Deprecar/eliminar endpoints legacy `RoleApplication` y `/admin/applications` (opcional)
- [ ] UI preferencias `notifyProducerEventStatus` en portal (backend ya soporta; default `true`)

---

## Legal Admin (documentos administrables) — módulo técnico cerrado

> Referencia operativa: **`docs/legal/LEGAL_ADMIN_MODULE.md`** · QA manual: **`docs/dev/LEGAL_ADMIN_QA_SMOKE.md`** · Smokes: `pnpm --filter api run smoke:legal`

- [x] **Slice 2 (2026-05-24):** modelos Prisma, migración, schemas shared, módulo `legal`, endpoints lectura, seed `seed:legal-documents`
- [x] **Slice 3 (2026-05-24):** `PATCH` metadata, `POST` draft/publish, archivado automático, validación anti-placeholder, `AuditLog` en mutaciones, smoke ampliado `test:legal-documents`
- [x] **Slice 4 (2026-05-24):** UI admin `/admin/legales` (listado, detalle, versiones), `LegalDocumentsRepo`, hooks TanStack Query, nav admin «Legales»
- [x] **Slice 5 (2026-05-24):** páginas públicas `/legal/[slug]` dinámicas (API publicada, metadata, 404 controlado)
- [x] **Slice 6 (2026-05-24):** `GET/POST /me/legal/*`, requirements, aceptación por versión, hooks/componentes reutilizables, `test:me-legal-acceptance`
- [x] **Slice 7 (2026-05-24):** footer legales, registro + `POST /me/legal/accept` post-signup, checkout (`/me/cart`, `/checkout/*`), banner portal comercial, `GET /public/legal/requirements`
- [x] **Slice 8 (2026-05-24):** QA/hardening, `smoke:legal`, `docs/legal/LEGAL_ADMIN_MODULE.md`, smoke manual `docs/dev/LEGAL_ADMIN_QA_SMOKE.md`
- [x] **Slice Legal Content 1 (2026-05-24):** `seed:legal-content` — importa `docs/legal/*.md` como DRAFT (no auto-publish)
- [x] **Legales V2 (2026-05-24):** layout portales ampliado (`PORTAL_BODY_CLASS` `max-w-screen-2xl`, `PortalPageContext` + `PageContainer` sin doble `max-w`); listado `/admin/legales` — tabla administrativa original (`overflow-x-auto`, `min-w-[900px]`, `md:block`) + cards mobile (`md:hidden`)
- [x] **Slice Legal Content 2 (2026-05-24):** aclaraciones productor ↔ referido en `docs/legal/` (`terms_general`, `producer_terms`, `referrer_terms`) + disclaimers UI referidos/productor; actualizar borradores con `seed:legal-content --force` (sin auto-publish)
- [ ] Revisión/aprobación cliente y **publicación** de versiones legales en `/admin/legales` — en prod hay **bootstrap temporal** (Mayo 2026); reemplazar antes de cerrar go-live
- [ ] Confirmar publicación de aclaraciones legales productor ↔ referido (tras publish manual en admin)
- [x] **V3.1 Etapa 11 (2026-06-10):** auditoría publicación legales + `EVENT_PUBLICATION` + bloqueo publicar evento — `docs/audits/V3_1_STAGE_11_LEGAL_CLOSING.md`; smoke `smoke:v31-event-publication-legal`
- [ ] Publicar `producer_terms`, `gastro_terms`, `hotel_terms`, `referrer_terms` en `/admin/legales` (requeridos para registro comercial desde hotfix `b7be41d`; en BD local suelen estar DRAFT v1)
- [ ] Bloqueos duros otras verticales (descuentos gastro, pago referido, etc.) si faltan términos
- [ ] Migrar disclaimers hardcoded (transferencia, referidos) a documentos publicados

### Registro / legales (checklist V2 — integración)

- [x] Aceptación obligatoria términos generales en registro (`SIGNUP`, docs publicados)
- [x] Aceptación obligatoria términos **comerciales por perfil** en registro (`producer_terms`, `gastro_terms`, `hotel_terms`, `referrer_terms` — hotfix `b7be41d`, migración `20260624140000`)
- [x] Links legales en registro, checkout, footer, portales
- [x] Matriz campos signup vs onboarding por perfil — `docs/onboarding/PROFILE_FIELDS_MATRIX.md`
- [x] Schemas register/apply alineados (Slice 3) — `docs/onboarding/REGISTER_SCHEMA_ALIGNMENT.md`
- [x] Hardening legal signup (Slice 4) — `docs/onboarding/LEGAL_SIGNUP_HARDENING.md` (requirements `canProceed`, register transaccional, retry UI)
- [x] Pulir formulario registro comprador / wizard base (Slice 5) — `docs/onboarding/REGISTER_BUYER_WIZARD_BASE.md`
- [x] Pulir formulario registro productora (Slice 6) — `docs/onboarding/REGISTER_PRODUCER_FORM.md`
- [x] Pulir formulario registro gastronómico (Slice 7) — `docs/onboarding/REGISTER_GASTRO_FORM.md`
- [x] Rental / proveedor equipos: sin wizard V2, admin + CTA público (Slice 8) — `docs/onboarding/REGISTER_RENTAL_DECISION.md`
- [x] Pulir formulario registro hotel (Slice 9) — `docs/onboarding/REGISTER_HOTEL_FORM.md`
- [x] Pulir formulario registro referido (Slice 10) — `docs/onboarding/REGISTER_REFERRER_FORM.md`
- [x] Textos de responsabilidad UX por tipo de usuario centralizados (Slice 11) — `docs/onboarding/PROFILE_RESPONSIBILITY_COPY.md`
- [x] Estado visual completitud/onboarding post-registro (Slice 12) — `docs/onboarding/PROFILE_COMPLETION_ONBOARDING.md`
- [x] Mensajes de error y validaciones visibles en registro (Slice 13) — `docs/onboarding/REGISTER_ERROR_VALIDATION_UX.md`
- [x] UX mobile + accesibilidad registro completo (Slice 14) — `docs/onboarding/REGISTER_ONBOARDING_SMOKE.md`
- [x] Fixes registro email duplicado + hotel provincia/ciudad (Slice 12.5) — `docs/onboarding/REGISTER_FORM_FIXES_EMAIL_HOTEL_LOCATION.md`
- [x] Registro gastro: select provincia/ciudad dependiente (Slice 12.6) — `docs/onboarding/REGISTER_GASTRO_LOCATION_SELECT.md`
- [x] **Bloque registro/onboarding por tipo de usuario (V2) cerrado** — slices 1–14 + 12.5–12.6; smoke: `docs/onboarding/REGISTER_ONBOARDING_SMOKE.md`
- [ ] Redacción/publicación legal profesional por vertical (contenido en `docs/legal/`, no solo copy UX)

---

## Emails transaccionales (DonWeb SMTP)

> **Bloque cerrado PROD OK (2026-06):** [`EMAILS_CLOSING_AUDIT.md`](../../emails/EMAILS_CLOSING_AUDIT.md) · arquitectura [`EMAILS_ARCHITECTURE.md`](../../emails/EMAILS_ARCHITECTURE.md) · matriz [`EMAIL_MATRIX.md`](../../emails/EMAIL_MATRIX.md)

- [x] Auditar sistema actual (Resend, cola, `NotificationDeliveryLog`, callers, env, frontend prefs)
- [x] Propuesta arquitectura `MailProvider` + SMTP DonWeb `@yoteinvito.club` (Slice 1)
- [x] Slice 2: `MailProvider`, `ResendMailProvider`, `SmtpMailProvider`, `MAIL_PROVIDER`, `smoke:email`
- [x] Validación SMTP DonWeb **local** — `smoke:email` OK (`messageId`; host `c2821613.ferozo.com:465`, `no_reply@yoteinvito.club`)
- [x] **Producción VPS:** `MAIL_PROVIDER=smtp`, API `/health` OK, smokes por familia OK, pruebas manuales OK; password SMTP rotada en servidor (no en repo)
- [x] Slice 3: layout base + registry + renderer + 3 templates piloto + `sendTemplate` + `smoke:email-template`
- [x] Slice 3b: callers piloto — `AUTH_WELCOME_BUYER` (registro USER), `PRODUCER_EVENT_APPROVED` (aprobación admin), `OperationalAlertsEmailService` (`ADMIN_CRITICAL_ALERT`)
- [x] Slice 4 (tanda 1): `AUTH_WELCOME_PRODUCER|GASTRO|HOTEL|REFERRER`, `AUTH_VERIFY_EMAIL`, `PRODUCER_EVENT_REJECTED` + callers en `AuthService` / `ProducerEventStatusNotificationsService`
- [x] Slice 5: `TICKET_TRANSFER_*` (4) + `EVENT_REMINDER_24H`; callers transfer + cron; migración `NotificationKind` transfer status
- [x] Slice 6: `REVIEW_*` (7 templates) + `ReviewNotificationsService` con `emailTemplateId` (sin migración Prisma nueva)
- [x] Slice 7 (emails): `REFERRAL_*` (7 templates) + `ReferralEmailsService` + callers proposals/payments/association/commission; sin migración Prisma; sin automatizar pagos
- [x] Slice 8 (emails): `FAVORITE_EVENT_SOON`, `EXPECTED_EVENT_SOON`, `FOLLOWED_GASTRO_NEW_DISCOUNT` con template en callers; `FOLLOWED_PRODUCER_NEW_EVENT` / `FAVORITE_INTEREST_NEW_CONTENT` template listo (email sigue off)
- [x] Slice 9 (emails): `ADMIN_*` operaciones (5 templates + `ADMIN_CRITICAL_ALERT`); callers: evento `PENDING`, fallo GCS, fallo cola email; scanner/pago/factura pendientes
- [x] Slice 10 (emails): cierre técnico — [`EMAILS_CLOSING_AUDIT.md`](../../emails/EMAILS_CLOSING_AUDIT.md); eliminado legacy muerto (`renderWelcomeEmail`, `renderVerificationEmail`); legacy checkout/payouts conservado
- [ ] Slice 4b: `AUTH_PASSWORD_RESET` cuando exista flujo API de reset con email
- [ ] `REVIEW_PENDING_REMINDER` template + email en cron reviews (hoy solo in-app; `sendEmail: false` a propósito)
- [ ] Conectar `OperationalAlertsEmailService` a flujos críticos reales (email/pago/storage) cuando existan
- [ ] **Bloque pagos/checkout/facturación:** importar templates checkout/pagos/factura; migrar `renderOrderConfirmationEmail`, payouts, webhooks; ver `EMAILS_CLOSING_AUDIT.md` §7
- [ ] `EmailOutboundLog` + idempotencia checkout/auth + reintentos BullMQ explícitos
- [ ] Matriz completa checklist V2 §4 (bienvenidas por perfil, referidos, admin alertas, factura)
- [ ] UI preferencias email granulares (`notifyProducerEventStatus`, reviews, etc.)

---

## A. Infraestructura y backend

- [x] Ejecutar migraciones Prisma en producción VPS (`npx prisma migrate deploy` + `prisma generate`) — Mayo 2026; incluye hotfix `20260531072000_restore_user_push_subscription`
- [ ] Ejecutar migraciones Prisma en cada entorno futuro tras cambios de schema (mismo flujo: `migrate deploy`, no `pnpm db:migrate`)
- [ ] Confirmar cliente Prisma alineado con DB (hotel, inbox, **RentalLocation**, opening hours JSON, etc.)
- [ ] Rate limiting y hardening en producción (Nginx + Nest — pendiente post-deploy)
- [x] Variables Web Push documentadas (`USER_PORTAL.md`, `AI_ENTRYPOINT.md`, `BACKEND_CONTEXT.md`)
- [ ] Variables de entorno documentadas por app en plantilla centralizada (prod configuradas en servidor; valores no versionados)

### Producción técnica — VPS DonWeb (Infra 2B + hardening seguridad, Mayo 2026)

> **Auditorías:** [`PREPRODUCTION_DEPLOY_AUDIT.md`](../../audits/PREPRODUCTION_DEPLOY_AUDIT.md) · [`PRODUCTION_SECURITY_HARDENING_AUDIT.md`](../../audits/PRODUCTION_SECURITY_HARDENING_AUDIT.md)  
> **Runbook:** [`docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md`](../../deploy/DONWEB_PRODUCTION_RUNBOOK.md) — §24 ejecución real, §25 seguridad post-deploy  
> **Checklist V2:** `docs/dev/Yo_Te_Invito_Checklist_V2_Produccion.md` § Producción técnica

**Estado actual:** VPS DonWeb productivo con systemd + Nginx + HTTPS. Web/API/Scanner en **`yoteinvito.club`**. **Storage V2 cerrado funcional (2026-05-31).** **SEO baseline:** auditoría SEO 1 — [`SEO_TECHNICAL_AUDIT.md`](../../audits/SEO_TECHNICAL_AUDIT.md). **SEO 3–8 aplicado:** OG/Twitter global + icons/manifest, metadata estática rutas base, `robots.ts`, **sitemap final (SEO 9)**, metadata dinámica fichas públicas principales, canonical/dedupe, JSON‑LD. Pendiente: **GSC manual** (propiedad + TXT + envío sitemap), `noindex` portales (SEO 2).

| Ítem | Estado |
|------|--------|
| Contratar VPS | [x] DonWeb — Ubuntu 24.04, IP `179.43.124.145` |
| Configurar dominio | [x] `yoteinvito.club` + `www` / `api` / `scanner` (DNS DonWeb; correo MX/SPF/DKIM/DMARC preservados) |
| PostgreSQL producción | [x] Local VPS — DB `yo_te_invito`, usuario `yti_app`, tenant `tenant-demo` |
| Redis producción | [x] Local VPS |
| Variables de entorno | [x] API / web / scanner — permisos `600`, owner `deploy:deploy`; secretos rotados (Mayo 2026) |
| Migraciones Prisma | [x] `npx prisma migrate deploy` (no `pnpm db:migrate`); hotfix `20260531072000_restore_user_push_subscription` |
| Usuario admin real | [x] `felipe.e.salom@gmail.com` + `user:restore-master` |
| Seed subcategorías | [x] `seed:subcategories` + `seed:legal-documents` |
| SSH hardening | [x] `ssh yoteinvito` → `deploy@…:5230`, clave, sin root/password |
| UFW base | [x] Solo `5230`, `80`, `443`; regla `200.58.112.191` eliminada |
| Backups automáticos | [x] GCS cerrado 2026-05-31 — timer 03:30, restore drill, lifecycle 30d — [`GCS_BACKUPS_RUNBOOK.md`](../../deploy/GCS_BACKUPS_RUNBOOK.md) |
| Storage V2 GCS (upload + formularios + smokes) | [x] Cerrado funcional prod 2026-05-31 — §24.9 DONWEB |
| Logs / monitoreo | [ ] |
| Rate limiting / hardening fino | [ ] Nginx/Nest; bind apps a `127.0.0.1`; revisar postfix `:25`, snmpd `:161` |

#### Pendientes críticos post-deploy (producción)

**Cerrado (hardening Mayo 2026):**

- [x] **Rotar secretos:** password root VPS, password DB `yti_app`, `JWT_SECRET`, `NEXTAUTH_SECRET` (sesiones viejas pueden requerir re-login)
- [x] SSH por clave; root SSH y login por password deshabilitados (`ssh yoteinvito`, puerto `5230`, usuario `deploy`)
- [x] `DEV_AUTH_ENABLED=false`, `NODE_ENV=production` en API; permisos `600` en `.env`
- [x] UFW: solo `5230` / `80` / `443`

**Hotfix migración (Mayo 2026):** tabla `UserPushSubscription` faltaba en prod pese a modelo en `schema.prisma` — migración `20260531072000_restore_user_push_subscription` (idempotente). Ver auditoría de hardening.

**Pendiente:**

- [x] **Backups automáticos** — PostgreSQL → GCS; VPS 2026-05-31; lifecycle `backups/postgres/` 30 días.
- [x] **Admin Rentals upload GCS** — cover + galería productos.
- [x] **Admin Eventos + Excursiones upload GCS** — publicaciones-generales (event/excursion) + operador excursiones.
- [x] **Storage V2 producción** — deploy slices 6–11, upload UI, `smoke:storage-upload` + `smoke:storage-upload-auth` PASS (2026-05-31).
- [ ] **Storage V2 ops legacy (no bloqueante):** auditoría data-URL read-only; migración por lotes post-backup; auditoría/cleanup huérfanos manual; CDN; signed URLs `private/*`; smokes cross-owner con fixtures.
- [ ] Rate limiting Nginx; rate limiting Nest (slice código)
- [ ] Monitoreo / alertas (disco, servicios, certificado TLS)
- [ ] `certbot renew --dry-run` documentado
- [ ] Health check extendido (DB/Redis), no solo `GET /health`
- [ ] Bind `yti-api` / `yti-web` / `yti-scanner` a `127.0.0.1` (hoy escuchan en `*`, UFW bloquea externo)
- [ ] Revisión `postfix` (puerto 25) y `snmpd` (puerto 161)
- [ ] **Legales:** reemplazar bootstrap temporal por contenido aprobado en `/admin/legales`
- [ ] Smoke completo desde dominio real (home, login, admin, checkout demo, scanner QR, emails si Resend)
- [ ] Getnet **go-live cerrado** — redirect VPS OK; webhook portal configurado; **código** acepta payload Web Checkout (`ed0cc3e`); falta deploy VPS + re-prueba pago + tickets automáticos + merge `main` — [GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md](../../payments/GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md), [GETNET_WEBHOOK.md](../../payments/GETNET_WEBHOOK.md).
- [x] Deploy VPS `feat/v1-s03-api-foundation` — servicios `yti-*` active; smokes config/auth/dry-run OK.
- [x] Alias URLs fijas portal Getnet (`/checkout/success`, `/checkout/error`, `/api/getnet/callback`) — [GETNET_PORTAL_URL_COMPATIBILITY.md](../../payments/GETNET_PORTAL_URL_COMPATIBILITY.md).
- [x] Web Checkout contrato producción (OAuth body, `GETNET_GLOBAL_*` fallback, payload `customer` + `physical_goods`, `merchant_id` opcional) — [GETNET_WEBCHECKOUT_REDIRECT_IMPLEMENTATION.md](../../payments/GETNET_WEBCHECKOUT_REDIRECT_IMPLEMENTATION.md).
- [x] Smoke productivo payment-intent local (`GETNET_WEBCHECKOUT_CONFIRM_PROD=yes`, amount 50000) — [GETNET_PRODUCTION_SMOKE.md](../../payments/GETNET_PRODUCTION_SMOKE.md).
- [x] Redirect productivo app → Getnet hosted checkout (VPS) — [GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md](../../payments/GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md).
- [x] Webhook payload Web Checkout — acepta `payment.result.status` (`Authorized`/`Denied`); lookup `payment_intent_id` + `order_id`; commit `ed0cc3e` — [GETNET_WEBHOOK.md](../../payments/GETNET_WEBHOOK.md).
- [x] Webhook Portal Getnet — URL callback + Basic Auth configurados (`.env` + portal).
- [x] Prueba de pago VPS — webhook **recibido** en API; rechazado por schema pre-`ed0cc3e` (`invalid_payload: status Required`).
- [ ] Deploy VPS con `ed0cc3e` (fix webhook payload).
- [ ] Re-prueba pago mínimo autorizado + webhook `Authorized` procesado + emisión tickets automática.
- [x] **Recuperación manual Getnet Web Checkout** — 3 pagos `PENDING`/`EXPIRED` → `APPROVED`/`PAID`/tickets vía `payments:reconcile-getnet-approved-manual` (incl. resume parcial) — [GETNET_MANUAL_RECONCILIATION_RUNBOOK.md](../../payments/GETNET_MANUAL_RECONCILIATION_RUNBOOK.md).
- [ ] **Getnet antifraude en nuevas operaciones** — rechazos `Denied` / `Anti-fraud rule achieved` en checkout nuevo; escalar con soporte Getnet si persisten (separado del recovery histórico).

## Getnet Web Checkout Redirect — estado VPS

- Rama: `feat/v1-s03-api-foundation` (`ed0cc3e` webhook; recovery manual `9e3b406`–`4707af5`).
- `main` sin cambios.
- Redirect a Getnet hosted checkout: OK.
- Webhook portal configurado; payload Web Checkout aceptado (`payment.result.status`).
- **Recovery manual cerrado:** 3 pagos históricos recuperados — ver [GETNET_MANUAL_RECONCILIATION_RUNBOOK.md](../../payments/GETNET_MANUAL_RECONCILIATION_RUNBOOK.md).
- Pendiente operativo: re-prueba pago nuevo con webhook automático; antifraude Getnet en operaciones nuevas.
- [ ] **SEO técnico (SEO 2–9):** robots/sitemap, no-index portales, metadata dinámica, JSON-LD, GSC — baseline [`SEO_TECHNICAL_AUDIT.md`](../../audits/SEO_TECHNICAL_AUDIT.md)

### Google Cloud — Etapa A manual (cerrada) / Etapa B (Storage cerrado; Maps/SEO pendiente)

> **Runbook:** [`docs/deploy/GOOGLE_CLOUD_RUNBOOK.md`](../../deploy/GOOGLE_CLOUD_RUNBOOK.md)  
> **Checklist V2:** `docs/dev/Yo_Te_Invito_Checklist_V2_Produccion.md` § Google Cloud · GSC · SEO

**Etapa A — hecho en consola GCP (sin integración en app aún):**

| Ítem | Estado |
|------|--------|
| Proyecto GCP `yoteinvito-1721413433327` | [x] Billing activo; colaborador `felipe.e.salom@gmail.com` |
| Budget alerts GCP (50/80/100%) | [ ] Manual Billing — runbook §3.5 |
| GCS bucket prod `yti-prod-storage` | [x] Privado, `southamerica-east1`, uniform access, soft delete 7d |
| Service Account `yti-backend-storage` | [x] Rol Storage Object Admin sobre bucket |
| Bucket staging | Omitido por decisión — prod directa |
| Maps API Key `YTI Web Maps PROD` | [x] Referrers `yoteinvito.club` / `www`; APIs: Maps JS, Places New, Geocoding |
| Variables Maps documentadas | [x] `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (valor solo en VPS/secretos) |
| Search Console dominio | [ ] Propiedad + verificación DNS TXT pendiente confirmar |

**Etapa B — pendientes principales:**

#### Backups PostgreSQL → GCS — cerrado 2026-05-31

- [x] Bucket GCS productivo creado (`yti-prod-storage`)
- [x] Service Account creada (`yti-backend-storage`)
- [x] Script repo + runbook ([`GCS_BACKUPS_RUNBOOK.md`](../../deploy/GCS_BACKUPS_RUNBOOK.md))
- [x] Instalar credencial GCP en VPS
- [x] Configurar `.pgpass` + `backup-gcs.env` en VPS
- [x] Configurar timer systemd (`yti-postgres-backup.timer`, 03:30)
- [x] Ejecutar primer backup manual
- [x] Ejecutar restore drill (2026-05-31)
- [x] Definir lifecycle/retención automática en bucket (`backups/postgres/` → 30 días)

#### Storage uploads — **cerrado funcional producción (2026-05-31)**

- [x] Estrategia buckets público/privado — [`GCS_STORAGE_STRATEGY.md`](../../deploy/GCS_STORAGE_STRATEGY.md)
- [x] Bucket `yti-prod-public-assets` + CORS en GCP + env `GCS_*` en VPS
- [x] API upload + ownership + formularios Admin/productora/gastro/hotel
- [x] Tooling ops (audit/migrate data-URL, orphan audit/cleanup, smokes)
- [x] Deploy VPS + upload UI + `smoke:storage-upload` + `smoke:storage-upload-auth` PASS

**Ops legacy (no bloqueante):**

- [ ] Auditoría read-only data-URL (`storage:audit-data-urls`)
- [ ] Migración data-URL por lotes (`storage:migrate-data-urls --confirm`, post-backup)
- [ ] Auditoría huérfanos + cleanup manual post-revisión
- [ ] CDN `cdn.yoteinvito.club`; signed URLs `private/*`
- [ ] `smoke:storage-global` / cross-owner con fixtures reales

#### Otros Etapa B

- [ ] Budget alerts en GCP
- [ ] Maps: key en `.env.production` web, autocomplete, lat/lng, fichas públicas, smoke
- [x] SEO técnico — auditoría baseline (SEO 1) [`SEO_TECHNICAL_AUDIT.md`](../../audits/SEO_TECHNICAL_AUDIT.md)
- [ ] SEO implementación slices 2–9 (robots, sitemap, metadata, JSON-LD, GSC)

---

## B. Pagos y producción

- [ ] Integrar proveedor de pago real (hoy: demo confirm)
- [ ] Webhooks / reconciliación de pagos
- [ ] Política de reembolsos y revocación en flujo real

---

## C. Vertical hotel

**Gastro y Hoteles V2 (2026-05-22):** bloque checklist cerrado — discovery Próximamente, portal editable, ficha pública, E2E mínimo. Pendientes abajo son post-V2.

- [ ] Usuario hotel de prueba en Prisma (registro manual; sin `demo:seed`)
- [x] Edición de ficha desde portal `/hotel` (Slice 10: `GET/PATCH /hotel/me`, `/hotel/editar`; discovery sigue Próximamente)
- [x] Portal `/hotel/valoraciones` — listado + réplica (`POST /hotel/reviews/:id/reply`)
- [x] Hoteles V2 «Próximamente» — rutas públicas y portal sin CTAs de reserva (Slice 8–11: `/hoteles`, `/hoteles/[id]` informativa, portal editable, API pública hotel)
- [x] E2E mínimo hotel (`e2e/hotel.spec.ts`, `E2E_HOTEL_*`, `docs/hotel/HOTEL_E2E.md`) — portal, ficha pública, gateway, admin tab
- [ ] E2E: apply → admin aprueba → home carrusel `hotel` (fuera de V2; discovery sin carrusel hotel)

---

## D. Gastro

**Admin Gastro Locations (2026-06-02):** bloque cerrado (slices 2–5) — `docs/audits/ADMIN_GASTRO_LOCATIONS_AUDIT.md`. CRUD admin + QA smoke documentado.

- [x] Admin Gastro Slice 2 — backend CRUD locales (`GastroProfile`, `GastroPublicEventSyncService`, schemas shared)
- [x] Admin Gastro Slice 3 — listado `/admin/gastronomicos` (tabla + cards mobile, filtros URL, status patch)
- [x] Admin Gastro Slice 4 — formularios `/admin/gastronomicos/nuevo` y `…/editar` (`GastroLocalForm` mode admin, mutations POST/PATCH)
- [x] Admin Gastro Slice 5 — QA smoke + ajuste fino (ruta canónica `/gastronomicos/[profileId]`, CTA solo ACTIVE+publicado, guía manual en auditoría)

**Gastro y Hoteles V2 (2026-05-22):** bloque V2 operativo cerrado (QR, scanner, contenido, ficha, dashboard, reviews/follows). **Storage imágenes GCS — cerrado prod 2026-05-31.** Pendientes: `smoke:gastro-discounts` npm, E2E gastro dedicado.

- [x] Payload QR descuentos v1 (`yti:gastro-discount:v1:discountId:token`) — emisión en claim/aprobación; ver `docs/gastro/GASTRO_DISCOUNT_QR.md`
- [x] Scanner PWA: `POST /scanner/gastro-discounts/validate`, payload v1, `GastroDiscountValidation.claimId` (Slice 5)
- [x] Persistencia real de contenido gastro (`GastroContent` Prisma + `/gastro/events/:eventId/content`; público en ficha `GET /public/gastro-locations*`)
- [x] Ficha pública gastro pulida (`/restaurants/[id]`, `GastroPublicDetailContent`; sin ticketera; redirect `/events/:id` gastro → restaurants)
- [x] Dashboard gastro V2 (`GET /gastro/dashboard`, KPIs reales, alertas, `/gastro/validaciones` con filtros y paginación)
- [x] Gastro + Reviews V2 + follows + alerta `FOLLOWED_GASTRO_NEW_DISCOUNT` (Slice 7 — `docs/gastro/GASTRO_FOLLOWS_NOTIFICATIONS.md`)
- [ ] Storage V2 ops legacy (data-URL audit/migrate, huérfanos, CDN) — no bloqueante; upload GCS [x] prod 2026-05-31
- [x] Portal `/gastro/valoraciones` — listado + réplica (`POST /gastro/reviews/:id/reply`)

---

## E. Rentals (Equipos y Rentals)

- [x] Admin: locales + productos por local, horarios estructurados, imágenes header/galería
- [x] Detalle público: hero con cover, galería miniaturas + modal, tarjetas local/WhatsApp (sin layout evento)
- [x] WhatsApp: número real por local (`whatsappPhone` en `RentalLocation`, CTA público sin fallback demo)
- [x] Cards públicas discovery: badge «Alquiler», local/subcategoría, sin fecha/entradas (`contentCardPresentation.ts`)
- [x] Subcategorías rental en explore/home/categoría (`seed:subcategories`, filtros explore, `SubcategoryRail`, cards con `subcategoryName`)
- [x] Auditoría anti-alojamiento rentals (`lib/rentals/publicCopy.ts`, gateway Unsplash kayaks, sin 🏠 en hero)
- [x] Detalle público mobile (`RentalProductDetailContent`, `RentalMobileStickyCta`, CTA «Consultar disponibilidad», horario solo en `RentalLocalCard`, galería sin duplicar cover)

---

## F. Admin y operaciones

- [x] Cola de eventos pendientes visible en dashboard (`GET /admin/dashboard`, `AdminPendingEventsQueue` en `/admin`)
- [x] Mejorar filtros de eventos admin (`/admin/eventos`, `GET /admin/events` extendido, filtros URL + tabs)
- [x] Mejorar filtros de usuarios admin (`/admin/usuarios`, `GET /admin/users` extendido, filtros URL + paginación, perfiles en listado)
- [x] Eliminar usuario seguro desde admin (`delete-preflight` + `DELETE /admin/users/:id`, UI modal, audit) — ver `docs/audits/ADMIN_USER_DELETE_AUDIT.md`
- [x] Confirmar gestión completa de subcategorías (`/admin/categorias`, CRUD 4 verticales activas, hotel Próximamente, `seed:subcategories` intacto)
- [x] Maps Etapa B — prod OK (migración, build, autocomplete, Ver ubicación, JSON-LD) — audit §23–25
- [x] Auditoría con filtros útiles en UI (`/admin/auditoria`, `GET /admin/audit-logs` extendido)

**Bloque Admin Operativo (Slices 1–5, 2026-05):** cerrado — dashboard + cola pendientes, eventos/usuarios/auditoría con filtros API, subcategorías admin, hoteles «Próximamente» en dashboard y categorías. Fuera de bloque: pagos reales, portal productor completo. **Storage GCS admin — cerrado prod 2026-05-31.**

---

## G. Frontend — UX y calidad

- [x] Compresión JPEG al subir galería/header (`RentalProductImagesForm` + `lib/image-compress.ts`) — verticales no-rental; **Admin Rentals** usa GCS desde Storage 4
- [x] Empty / loading / error consistentes en portal `/me/*` (QueryError, EmptyState, skeletons)
- [ ] Empty / loading / error consistentes (resto del sitio)
- [x] `next/image` + dominios remotos GCS (Storage 5)
- [ ] SEO metadata por ficha pública
- [ ] Sidebar móvil para portales
- [ ] Accesibilidad en modales
- [ ] Tema claro (opcional)

---

## H0. Footer público completo (2026-05-24) — bloque cerrado + refresh 2026-06-23

> Auditoría: `docs/audits/PUBLIC_FOOTER_AUDIT.md` · Smoke: `PUBLIC_FOOTER_SMOKE.md` · Cierre: `PUBLIC_FOOTER_CLOSING_AUDIT.md` · Checklist V2 § Footer público completo

- [x] Slices 1–5: auditoría, visibilidad, API contacto pública, UI dark premium, responsive/a11y
- [x] `GET /public/platform-config` + `usePublicPlatformConfig` (footer sin `/admin/config`)
- [x] **Refresh 2026-06-23** (`772a227`): layout 3 columnas (marca / Instagram / contacto), legales inline, crédito dev simplificado; `FooterInstagramHighlight`, estilos `footerStyles.ts`
- [x] Datos reales: Instagram, contacto institucional, web/red equipo desarrollador (post-bloque)

---

## H. Home y descubrimiento

- [x] Pantalla editorial post-splash / gateway (`/`, `/categorias`, grilla 2×2, copy Bariloche, footer home/explore — Slice 5)
- [x] Páginas `/categoria/[category]` + carruseles cruzados (`CrossCategoryRails`, Slice 6)
- [x] Home global: carruseles por `rankingScore` («más recomendados» / «mejor puntuados») vía `GET /public/events/recommended` + `useCategoryCarousels`
- [x] Landing por categoría: mismos carruseles en `/categoria/[category]`
- [x] Tabs de categoría en hero anónimo (Path A — 4 categorías sin hotel; `HOME_DISCOVERY_TABS`)
- [x] `fromPrice` / `producerName` en listados API (`GET /public/events*`, schema `EventSummary`)
- [x] Regla eventos vencidos en discovery público (`event-public-visibility.util.ts` + `PublicEventsService.publicWhere`)
- [x] `/explore` con filtros URL y metadata en cards (Slice 3)
- [x] Trending por `viewCount` (Slice 7)
- [ ] “Guardar para después” persistido
- [ ] Smoke E2E Playwright del flujo discovery (manual OK; automatizado pendiente)

---

## I. Tickets y Canvas

- [x] Render del ticket comprador desde `TicketTemplate` (`BuyerTicketVisual`, `/me/tickets/[ticketId]`)
- [x] QR comprador production-ready (mín. 200px, quiet zone, `yti:v1:` sin transformar)
- [x] Impresión ticket (`@media print`, metadatos, estado visible en print)
- [x] Compatibilidad scanner documentada + smoke `qrPayload` / `TRANSFER_PENDING` rechazado
- [ ] Validación final en staging con dispositivo físico (papel + lector en puerta)

---

## J. Referidos y documentación

- [x] Marketplace reventa eliminado — solo transferencia personal (`20260605120000_remove_resale_marketplace`)
- [x] Comisiones referidores — reglas definitivas (`docs/referrals/REFERRALS_V2.md`)
- [x] Referidos V2 Slice 2 — API propuestas comerciales (`ReferralCommercialProposal` / `Agreement`, rutas producer/referrer)
- [x] Referidos V2 Slice 3 — cálculo comisión generada por orden PAID (`ReferralCommissionService`, hook pagos)
- [x] Referidos V2 Slice 4–7 — portales, solicitud de pago manual, métricas
- [x] Referidos V2 Slice 8 — QA: `smoke:referrals`, `test:referral-proposals|commission|payment-requests`
- [ ] Deprecar flujo legacy `POST /me/commissions/request` y tab comisiones legacy en evento (opcional)
- [x] Unificar docs context (`PROJECT_CONTEXT`, `FRONTEND_CONTEXT`, `BACKEND_CONTEXT` sin sufijos V1/V2/V3)
- [ ] Mantener este archivo al cerrar slices

---

## K. Productoras / Proveedores (portal + reseñas)

**Reviews V2 — reputación y moderación (checklist producción § Reviews):** [x] UI pública, perfil comentarista, filtros, cola admin disputas, notificaciones in-app/email/push, reporte `/admin/reviews` + export CSV. Doc: `docs/reviews/REVIEWS_V2.md`.

- [x] Perfil productor por bloques: API `GET/POST/PATCH /producer/profile`, rutas `/producer/profile/*` (create, identity, images, contact)
- [x] Slice 8: hub `/producer/profile` con completitud (frontend), preview pública liviana, bloques con estado, formularios pulidos; ficha `/producers/[id|slug]` sin cambios de contrato
- [x] Ficha pública productor (`/producers/[id|slug]`) y reseñas públicas de eventos
- [x] Portal: `/producer/comments` — reseñas de eventos + solicitud de revisión (disputa) vía inbox
- [x] Admin: cola `/admin/review-disputes` para resolver disputas de reseñas
- [x] Pulir cola admin disputas: contexto en listado (reseña, autor, entidad, productor, motivo, estado review), filtros `status`/`category`/`q`, confirmaciones en acciones, hide/restore, tabla + cards mobile, auditoría
- [x] Reseñas B2B (`CommercialRelationshipReview`): API + UI portal (valoración comercial privada)
- [x] Reviews V2 base: aspectos 1–10 por categoría, estados moderación, ranking/reputación servicios, `POST /me/reviews`, `GET /public/reviews*`, perfil `/users/[userId]` (ver `docs/reviews/REVIEWS_V2.md`)
- [x] UI pública: listados con desglose aspectos vía `listPublicV2` en fichas detalle (eventos, gastro, rental, excursión, hotel)
- [x] Slice UI pública reviews: jerarquía premium (`ReviewSummary`/`ReviewCard`), empty/loading/error (`ReviewEmptyState`, `ReviewListSkeleton`, `QueryError`), paginación unificada, productora pública y `/users/[userId]` alineados
- [x] Perfil público comentarista `/users/[userId]`: header reputación, stats API (`averageOverallRating`, `categoriesCommented`, `reviewsWithOfficialReplyCount`), 404/empty, hook `useUserPublicReviews`, sin email en display público
- [x] Filtros reviews: API pública `sort`/`replyFilter`/`overallRating`; UI `PublicReviewsFiltersBar` en fichas + perfil; portales managed con URL params; gastro/hotel con respuesta y orden
- [x] Carruseles «más recomendados» / «mejor puntuados» por `rankingScore` en landing por categoría y home global
- [x] Portal productora: aspectos, réplica, filtros 1–10 en `/producer/comments`
- [x] Slice 1: dashboard productor hub (`/producer`) — KPIs, engagement, alertas evento, próximos eventos (sin bloque accesos rápidos; navegación en sidebar)
- [x] Slice 2: métricas interacción — `viewCount` Event/ProducerProfile, `GET /producer/dashboard/metrics`, `POST /public/events|producers/.../view`
- [x] Slice 3: gestión eventos productor por estado — tabs, búsqueda, cards, empty states (`/producer/events`)
- [x] Slice 4: creación/edición eventos productor — formulario por bloques, validaciones visibles, preview, post-guardado (`/producer/events/new`, `/edit`, CTAs en detalle `?welcome=1` / `?saved=1`)
- [x] Slice 5: ticket types / tandas productor — cards resumen, timeline de tandas, ayuda UX, validaciones estructuradas, Ticket Studio link (`TicketTypesEditor` en detalle evento)
- [x] Slice 6: cortesías productor — `ProducerCourtesiesPageClient`, modos CONSUMES_BATCH / FREE_CAPACITY, listado otorgamientos, sin localStorage/fetch directo (`/producer/events/[eventId]/courtesies`)
- [x] Slice 7: referidos productor — ayuda UX, copy link con feedback, tabs mobile, evento refactor (`/producer/referrals`, `/producer/events/[eventId]/referrals`); aviso comisiones pendientes (sin inventar reglas)
- [x] Slice 8: perfil productor hub — completitud calculada en frontend (`producer-profile-completeness.ts`), checklist, preview liviana, bloques con badge, formularios con intro/ayuda; estado real `profile.status` (sin `publicVisibility` inventado); **slug único auto** desde `displayName` (`producer-profile-slug.util.ts`, sufijos `-2` si colisión)
- [x] Slice 9: comentarios productor — resumen con pendientes/disputas (API), filtros (respuesta, disputa OPEN, estado público, orden), cards/modales pulidos; `ManagedReviewsCommentsPage` parametrizado (gastro/hotel sin regresión)
- [x] Slice 10: notificaciones productor por estado de evento — `EVENT_APPROVED_BY_ADMIN` / `EVENT_REJECTED_BY_ADMIN`, hook en `AdminEventsService`, `ProducerEventStatusNotificationsService`, alertas en `/producer` vía `/me/notifications`
- [x] Trending real (`viewCount` + `rankingScore` en `GET /public/events/trending`; sin `recentScore` en schema — Slice 7)
- [x] Réplica gastro/hotel/admin por rutas dedicadas (`/gastro|hotel|admin/reviews/:id/reply`)
- [x] Formularios B2B con 4 aspectos comerciales (productora ↔ referido)
- [x] Smoke tests Reviews V2 — `pnpm --filter api run smoke:reviews` + guía `docs/guides/SMOKE_TESTS_GUIDE.md`
- [x] Perfil público comentarista `/users/[userId]` + badge reputación
- [x] Auth: JWT huérfano si usuario borrado → 401 en guard + `me.service` (logout/login; no spam `NotFoundError`)
- [x] Notificaciones reviews/disputas: `ReviewNotificationsService`, kinds V2, preferencias `notifyManagedReviews` / `notifyReviewEngagement`, bandeja `/me/notifications`
- [x] Reporting admin reseñas públicas: `GET /admin/reviews/report`, vista `/admin/reviews`, export CSV (máx. 500 filas; sin B2B)

_(Trending con `viewCount`: ver ítem Slice 2 arriba en § K.)_

---

## L. Portal usuario final (`/me/*`)

- [x] Etapa 0–1: docs + shared schemas + propuesta Prisma
- [x] Migración Prisma `20260601120000_user_portal_v1` (`UserCart`, `UserFavorite`, `UserExpectedEvent`, `TicketTransferOffer`, `TicketStatus` transfer)
- [x] Script migración `pnpm --filter api run migrate:user-portal-preferences` (dry-run / `--confirm`)
- [x] Backend: dashboard, cart, favorites, expected, activity, account, transfer offers; scanner rechaza `TRANSFER_PENDING`/`TRANSFERRED`
- [x] Backend: verificación manual / smoke script portal
- [x] Frontend: repos/hooks `mePortal`, `UserPortalLayout` `/me`, redirects `/cuenta/*` → `/me/*`
- [x] Carrito API para usuarios autenticados (evento + navbar); invitados siguen con `CartContext`
- [x] `EventEngagementRow` → `/me/favorites` y `/me/expected-events`
- [x] Migrar checkout público: `/checkout` → `/me/cart` si hay sesión; carrito API al agregar; `?orderId=` en checkout por evento
- [x] Detalle ticket portal (`/me/tickets/:id`) + transferencia V1 (crear/cancelar/aceptar)
- [x] Smoke tests API: `pnpm --filter api run smoke:user-portal` — ver `docs/guides/SMOKE_TESTS_GUIDE.md`
- [x] V2: notificaciones reales (cron 24h, email Resend, bandeja `/me/notifications`)
- [x] V2.1.3: push Web/Mobile base (`UserPushSubscription`, `/me/push-subscriptions`, `push-sw.js`, panel `/me/notifications`)
- [x] V2.1.2: reorden UX portal (inicio alertas/recomendados, Mi Carro, preferencias intereses/productoras/ciudad)
- [x] V2.1.4: alertas inteligentes — preferencias push, `deliver()` + canal `PUSH`, transferencias, reviews cron, CTA inicio
- [x] V2.1.4: hook publicación → seguidores productora (`EventPublicationAlertsService` + `FOLLOWED_PRODUCER_NEW_EVENT`)
- [x] V2.1.4: matching ciudad/categoría/subcategoría (`FAVORITE_INTEREST_NEW_CONTENT` + throttling simple por hora)
- [x] UI: preferencias de alertas push en desplegable (`InterestsDisclosure` en `/me/notifications`)
- [x] V2.2: ticket comprador + QR + impresión (`BuyerTicketVisual`, `DefaultBuyerTicket`, `@media print`, smoke `qrPayload`)
- [x] Seguir locales gastro (`UserGastroFollow`, `/me/gastro-follows`, `MePreferencesGastro`, `GastroFollowButton`)
- [x] V2: seguir productoras + recomendaciones (`UserProducerFollow`, `/me/producer-follows`, `/me/recommendations`)
- [x] Etapa 3 portal: pulido transferencia (email receptor, rechazo, cron expiración, textos legales)

---

## M. Scripts developer — auditoría npm (2026)

- [x] **A** Renombres: `seed:subcategories`, `user:restore-master`, `db:reset-dangerous`, `smoke:api`, `smoke:reviews` + `docs/dev/SCRIPTS.md`
- [x] **B** Smokes/E2E sin `@demo.local`; variables `SMOKE_*` / `E2E_*` obligatorias
- [x] **C** `user:inspect`, `user:test-login`, `debug:gastro-discounts`, `debug:admin-api`; scripts legacy fusionados/eliminados
- [x] **D** Cleanup post-smoke + `smoke:cleanup`; usuarios `*@smoke.yo-te-invito.test`; marcador `[smoke-test]` en reviews
- [x] **E** Context docs alineados (`AI_ENTRYPOINT`, `PROJECT_*`, `BACKEND_*`, `FRONTEND_*`, § M)
- [x] **Limpieza documental** `docs/guides/` → vigentes + `docs/legacy/guides/` + `DEVELOPER_SCRIPTS_GUIDE.md` + `SMOKE_TESTS_GUIDE.md`

---

## N. Usuario estándar + limpieza demo (2026-05)

- [x] Portal `/me/*` como hub único; redirects `/cuenta/*` → `/me/*`
- [x] Carrito API + checkout autenticado; `EventEngagementRow` en API
- [x] Transferencia personal V1 (`TicketTransferOffer`); sin marketplace reventa
- [x] Notificaciones `/me/notifications` + cron + push Web/Mobile (V2.1.3–V2.1.4); follows `/me/producer-follows`
- [x] Eliminados: `demo:seed*`, `demo:load`, LocalDB web, `/dev/seed`, `/reventa`, módulo `resale` API
- [x] Eliminados: Next.js `app/api/auth/*` y `app/api/admin/*` (solo NestJS)
- [x] Scripts: `user:*`, `smoke:*` con cleanup; `db:cleanup-content`, `db:reset-dangerous`
- [x] Context + guías developer alineados (`§ M`, `§ N`, `DEVELOPER_USERS.md`)

---

## O. Mejoras cliente V3.1 — auditoría Slice 0 (2026-06-06)

> Checklist: **`docs/dev/Yo_Te_Invito_Checklist_V3_1_Mejoras_Cliente.md`** · Auditoría: **`docs/audits/V3_1_FUNCTIONAL_AUDIT.md`**

- [x] Slice 0 — auditoría funcional/técnica V3.1 (`V3_1_FUNCTIONAL_AUDIT.md`)
- [x] Slice 1 — hints imagen centralizados + contadores (límite 220) + seed subcategorías excursiones (`V3_1_FUNCTIONAL_AUDIT.md` § Slice 1)
- [x] Slice 2 — fondo dark global, calendario/filtros mobile, `PublicDescriptionBlock`, badges cards, maps fallback UX (`V3_1_FUNCTIONAL_AUDIT.md` § Slice 2)
- [x] Slice 3 — menú/categorías mobile (`HomeCategoryStrip` + hero tabs), detalle excursión visual (`ExcursionDetailInfoGrid`)
- [x] Slice 4 — resúmenes 500 / subtítulo productora 400 (`content-limits.ts`, shared + API + web)
- [x] Slice 5 — galería Subir/Bajar en `RentalProductImagesForm` + `sortOrder` en detalle público
- [x] Slice 6 — links/redes gastro + excursiones (`external-links.ts`, migración, `PublicExternalLinksCard`)
- [x] Slice 7 — horarios/punto de encuentro/ubicación excursiones (`excursion-schedule.ts`, migración `20260611120000_excursion_schedule_fields`, formularios admin + `/excursiones/[id]`)
- [x] Slice 7.5 — smoke post-migraciones 6+7 (`smoke:v31-stabilization`, `V3_1_SLICE_7_5_STABILIZATION_SMOKE.md`); PATCH admin opcional (skip 401/403 sin credenciales)
- [x] Slice 8 — subcategorías múltiples fase 1 excursiones (`EventSubcategory`, `ExcursionSubcategoryMultiSelect`)
- [x] Slice 8.5 — smoke subcategorías (`smoke:v31-subcategories`, `V3_1_SLICE_8_5_SUBCATEGORIES_SMOKE.md`)
- [x] Slice 9 — admin archivar/dar de baja (`admin-content-lifecycle`, `V3_1_SLICE_9_ADMIN_ARCHIVE_SMOKE.md`)
- [x] Slice 10 — banners editoriales por categoría (`CategoryEditorialBanner`, `V3_1_SLICE_10_CATEGORY_BANNERS_SMOKE.md`)
- [x] Slice 11 — wizard productora 3 pasos (`V3_1_SLICE_11_PRODUCER_EVENT_WIZARD_SMOKE.md`)
- [x] Slice 12 — legal publicación Caso B informativo (`V3_1_SLICE_12_EVENT_PUBLICATION_LEGAL_SMOKE.md`); Caso A pendiente `producer_terms` publicado
- [x] Slice 13 — ratings 5/5 visual + `ContentCard` editorial fase 1 (`V3_1_SLICE_13_PUBLIC_CARDS_RATINGS_SMOKE.md`)
- [x] Slice 14 — QA pre-deploy (`V3_1_PRE_DEPLOY_QA_CLOSING.md`): migraciones 5/5 OK, builds OK, smokes DB 4/4 OK
- [x] V3.1 — validación DB local (Slice 14): `pnpm db:up` + `migrate deploy` + smokes `v31-*` OK

## P. Mejoras visuales V3.2 (2026-07-31)

> Checklist: **`docs/dev/Yo_Te_Invito_Checklist_V3_2_Mejoras_Visuales.md`** · Cierre: **`docs/audits/V3_2_QA_CLOSING.md`**

- [x] Slice 0 — auditoría (`V3_2_VISUAL_DISCOVERY_AUDIT.md`)
- [x] Slice 1 — banners categoría / subcat / footer accent
- [x] Slice 8 — Admin pendientes consolidados (sin borrar cola aprobación)
- [x] Slice 2 — cards públicas por vertical
- [x] Slice 3 — gastro discount cards + sin mini-preview
- [x] Slice 4 — combobox ciudad buscable
- [x] Slice 5 — sugerencias Explore (`/public/events/suggestions`)
- [x] Slice 6 — valoraciones caritas + Ver más / Valorar
- [x] Slice 7 — mini mapa lazy en modal ubicación
- [x] Slice 9 — descuentos en hero gastro
- [x] Slice 10 — Event/Gastro Próximamente + preview por rol (`category-availability.ts`; hotfix owners `b8dc571` 2026-08-07)
- [x] Slice 11 — docs/context + cierres
- [x] Hotfix cache HTML pública — `15f2776` (`V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md`)
- [x] Hotfix auth resend verificación — `ff6f8e0` (`AUTH_EMAIL_VERIFICATION_RESEND_CLOSING.md`)
- [x] Hotfix horarios gastro overnight — `920c5d7` (`V3_2_HOTFIX_GASTRO_OVERNIGHT_HOURS_CLOSING.md`)
- [ ] V3.2 — QA manual browser (smokes checklist)
- [ ] V3.2 hotfixes — QA/deploy producción (ver § Resumen operativo Hotfixes V3.2)

- [x] Hotfix admin gastro discovery — sync `publicEventId` al activar/editar (`smoke:v31-admin-gastro-discovery`, `V3_1_HOTFIX_ADMIN_GASTRO_DISCOVERY_SMOKE.md`)
- [ ] V3.1 — QA manual browser pre/post-deploy (checklist en `V3_1_PRE_DEPLOY_QA_CLOSING.md` §6)
- [x] Hotfix gastro public links — `/restaurants/[publicEventId]` sin redirect erróneo (`V3_1_HOTFIX_GASTRO_PUBLIC_LINKS.md`)
- [x] Hotfix descripción pública — `RENTAL_DETAIL_SECTION_TITLE` era className, no copy (`V3_1_HOTFIX_PUBLIC_DESCRIPTION_CLASSNAME.md`)
- [ ] Hotfix gastro — QA manual browser post-deploy (`/categoria/gastro`, `/explore?category=gastro`, click card)
- [x] V3.1 Etapa 1 — limpieza `/profiles` + navegación por rol (slices 1.1–1.5 código; doc `V3_1_STAGE_1_PROFILES_NAVIGATION_CLOSING.md`)
- [ ] V3.1 Etapa 1 — QA manual browser navegación por rol (matriz §5 doc cierre)
- [x] V3.1 Etapa 2 — UX pública (filtros, buscador, «Me interesa», fechas) — slices 2.1–2.5 código; doc `V3_1_STAGE_2_PUBLIC_UX_CLOSING.md`
- [ ] V3.1 Etapa 2 — QA manual browser UX pública (matriz §4 doc cierre)
- [ ] V3.1 Etapa 2 — buscador en navbar global (fase 2)
- [x] V3.1 Etapa 3 — cards editoriales fase 2 + ratings 5/5 — slices 3.1–3.8; doc `V3_1_STAGE_3_CARDS_RATINGS_CLOSING.md`
- [ ] V3.1 Etapa 3 — QA manual browser cards + reviews (matriz §7 doc cierre)
- [x] V3.1 Etapa 4 — etiquetas/tags (slices 4.1–4.7); doc `V3_1_STAGE_4_TAGS_CLOSING.md`; checklist §23
- [ ] V3.1 Etapa 4 — pendiente: búsqueda admin publicaciones por tag (§23.1)
- [x] V3.1 Etapa 5 — scanner PWA (slices 5.1–5.8); doc `V3_1_STAGE_5_CLOSING.md`; checklist §24.1–24.4
- [ ] V3.1 Etapa 5 — QA manual móvil + verificación prod `scanner.yoteinvito.club` (§24.2–24.3)
- [x] V3.1 Etapa 6 — PDF entradas (§24.5) + scanner offline (§24.6) — `docs/audits/V3_1_STAGE_6_SCANNER_OFFLINE_CLOSING.md`
- [x] V3.1 Etapa 7 — eventos multi-fecha (§25.1–25.2, slices 7.1–7.10) — `docs/audits/V3_1_STAGE_7_MULTI_DATE_EVENTS_CLOSING.md`; smoke `smoke:v31-event-occurrences`
- [ ] V3.1 Etapa 7 — QA manual puerta multi-fecha + regresión single-date en dispositivo
- [ ] V3.1 Etapa 8 — cambio de fecha de entrada por usuario (§25.3)
- [ ] V3.1 Scanner PWA prod — JWT login (pendiente desde Etapa 5)
- [ ] V3.1 — restante no bloqueante (maps prod §4.1, §5.2 links en descripciones, multi-subcategorías otras verticales, drag galería, migración DB ratings 1–5)
- [x] V3.1 Etapa 11 — legales Caso A código (`EVENT_PUBLICATION`, bloqueo `PENDING`) — `V3_1_STAGE_11_LEGAL_CLOSING.md`
- [ ] V3.1 Etapa 11 — QA manual browser legales + publicar `producer_terms` (y verticales) en admin — **bloquean registro comercial** si DRAFT (`b7be41d`)
- [x] V3.1 Etapa 0 — push rama `feat/v1-s03-api-foundation` (`892f611`, 2026-06-10) — `V3_1_STAGE_0_DEPLOY_CLOSING.md`
- [ ] V3.1 Etapa 0 — deploy VPS manual (SSH `deploy@179.43.124.145:5230`) + `prisma migrate deploy` + restart
- [ ] V3.1 Etapa 0 — QA manual servidor — `V3_1_STAGE_0_MANUAL_QA_SERVER_CHECKLIST.md`

---

## Referencias

| Documento | Uso |
|-----------|-----|
| `AI_ENTRYPOINT.md` | Índice IA + dev/QA rápido |
| `PROJECT_CONTEXT.md` | Visión + monorepo |
| `BACKEND_CONTEXT.md` | API + Prisma + scripts |
| `FRONTEND_CONTEXT.md` | Web + rentals UI + E2E |
| `FRONTEND_DEMO_NOTES.md` | Histórico demo |
| `guides/DEVELOPER_SCRIPTS_GUIDE.md` | Manual comandos npm |
| `guides/SMOKE_TESTS_GUIDE.md` | Smokes + E2E |
| `guides/README.md` | Índice guías vigentes |
| `docs/dev/SCRIPTS.md` | Referencia técnica IA |
| `legacy/guides/` | Histórico archivado |
| `docs/guides/DEMO_REMOVAL.md` | Regla pago demo / no datos demo |
| `docs/reviews/REVIEWS_V2.md` | Comentarios y valoraciones V2 |
| `docs/user/USER_PORTAL.md` | Portal usuario + push (V2.1.3–V2.1.4) + ticket (V2.2) |
| `docs/dev/Yo_Te_Invito_Checklist_V2_Produccion.md` | Checklist operativo V2 → producción |
| `docs/audits/GASTRO_HOTELES_V2_AUDIT.md` | Auditoría cierre Gastro/Hoteles V2 |
| `docs/audits/PUBLIC_FOOTER_AUDIT.md` | Footer público — bloque cerrado Slices 1–5 (2026-05-24) |
| `docs/audits/PUBLIC_FOOTER_SMOKE.md` | Smoke / QA footer público |
| `docs/audits/PUBLIC_FOOTER_CLOSING_AUDIT.md` | Auditoría de cierre bloque footer (2026-05-24) |
| `docs/hotel/HOTEL_E2E.md` | E2E Playwright vertical hotel |
| `docs/gastro/GASTRO_DISCOUNT_QR.md` | QR descuentos gastro v1 |
| `docs/audits/PREPRODUCTION_DEPLOY_AUDIT.md` | Preproducción / plan Producción técnica (Infra 1) |
| `docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md` | Runbook DonWeb + §24 ejecución real (Infra 2B) |
| `docs/emails/EMAILS_ARCHITECTURE.md` | Emails: auditoría + plan SMTP DonWeb |
| `docs/emails/EMAIL_MATRIX.md` | Matriz inicial de envíos por clase |
| `docs/user/USER_PORTAL_PRISMA_PROPOSAL.md` | Diff modelo (pre-migrate) |
| `docs/audits/V3_1_FUNCTIONAL_AUDIT.md` | Auditoría funcional V3.1 — Slice 0 (orden de implementación) |
| `docs/audits/V3_1_PRE_DEPLOY_QA_CLOSING.md` | QA pre-deploy V3.1 — Slice 14 (migraciones, smokes, deploy VPS) |
| `docs/audits/V3_1_STAGE_0_DEPLOY_CLOSING.md` | Etapa 0 — push, deploy VPS, smokes pre-push |
| `docs/audits/V3_1_STAGE_0_MANUAL_QA_SERVER_CHECKLIST.md` | QA manual post-deploy (Euge) |
| `docs/audits/V3_1_STAGE_13_VISUAL_HOTFIX_CLOSING.md` | Etapa 13 — dark global + gastro cards |
| `docs/audits/V3_1_HOTFIX_ADMIN_GASTRO_DISCOVERY_SMOKE.md` | Hotfix admin gastro → discovery público |
| `docs/audits/V3_1_HOTFIX_GASTRO_PUBLIC_LINKS.md` | Hotfix links cards gastro (`/restaurants` vs `/gastronomicos`) |
| `docs/dev/Yo_Te_Invito_Checklist_V3_1_Mejoras_Cliente.md` | Checklist mejoras cliente V3.1 (source of truth) |
| `docs/audits/V3_1_STAGE_2_PUBLIC_UX_CLOSING.md` | Cierre V3.1 Etapa 2 — UX pública |
| `docs/audits/V3_1_STAGE_3_CARDS_RATINGS_CLOSING.md` | Cierre V3.1 Etapa 3 — cards + ratings 5/5 |
| `docs/audits/V3_1_STAGE_4_TAGS_CLOSING.md` | Cierre V3.1 Etapa 4 — etiquetas/tags |
| `docs/audits/V3_1_STAGE_5_CLOSING.md` | Cierre V3.1 Etapa 5 — scanner PWA (5.1–5.8) |
| `docs/audits/V3_1_STAGE_7_MULTI_DATE_EVENTS_CLOSING.md` | Cierre V3.1 Etapa 7 — eventos multi-fecha (7.1–7.10) |
| `docs/audits/V3_1_STAGE_5_SCANNER_ACCOUNTS_SMOKE.md` | Smoke ownership `ScannerAccount` |
| `docs/audits/V3_1_STAGE_5_SCANNER_USERS_SMOKE.md` | Smoke gestión usuarios scanner portales |
| `docs/audits/V3_1_STAGE_16_BANNERS_RENDERING_CLOSING.md` | Etapa 16 — banners editoriales sin reemplazar publicaciones |
| `docs/audits/V3_1_STAGE_16_EXPLORE_CITY_FILTER_CLOSING.md` | Etapa 16 — filtro ciudad en Explore (navbar sin ciudad) |
| `docs/audits/GEO_ADDRESS_MAP_PIN_CLOSING.md` | Etapa GEO — geocoding backend + AddressMapPicker |
| `docs/audits/GEO_MAPS_STAGE_CLOSING.md` | Etapa GEO Georef + hotfixes address/dedupe/pin |
| `docs/audits/GASTRO_DISCOUNTS_QR_COURTESY_CLOSING.md` | Gastro descuentos QR, cortesías, Mi cuenta (v1) |
| `docs/audits/V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md` | Hotfix caché HTML discovery |
| `docs/audits/V3_2_HOTFIX_GASTRO_OVERNIGHT_HOURS_CLOSING.md` | Hotfix horarios gastro overnight |
| `docs/audits/AUTH_EMAIL_VERIFICATION_RESEND_CLOSING.md` | Hotfix reenvío email verificación |
| `docs/context/NEXT_CHAT_HANDOFF.md` | Handoff operativo — iniciar nuevo chat |
| `docs/audits/GASTRO_QR_COURTESIES_AUDIT.md` | Gastro QR / Cortesías V2 — cierre + QA |

