# PROJECT CONTEXT — Yo Te Invito

High-level project-wide summary. **Current state as verified from the repository.**

---

## 1. Overview

**Yo Te Invito** is a multi-tenant platform for discovery and ticketing, plus verticals:

| Category | `Event.category` | Notes |
|----------|------------------|--------|
| Events | `event` | Ticketing, scanner, referrals |
| Gastronomy | `gastro` | Discounts, inbox promos, validations |
| Excursions (**Actividades** en UI pública) | `excursion` | Content as events; label público V3.3 en `excursionPublicCopy.ts` |
| **Rentals** | `rental` | **Locales** (`RentalLocation`) + **products** (events linked to a local) |
| Hotels | `hotel` | `HotelProfile`, portal `/hotel` |

**Maturity**: Flujos productivos contra API + PostgreSQL (contenido manual; pago **demo** en checkout). Portales producer, admin, gastro, hotel, referrer, **portal usuario estándar `/me/*`**. Smokes/E2E con credenciales explícitas — sin seeds masivos ni `@demo.local`.

**Usuario estándar (2026-05):** comprador autenticado opera en `/me` (carrito, tickets, favoritos, eventos esperados, actividad, cuenta, **bandeja + push notifications**, seguir productoras). Rutas `/cuenta/*` redirigen a `/me`. Sin LocalDB ni usuarios demo automáticos.

---

## 2. Monorepo

```
yo-te-invito-v0.1/
├── apps/web/       # Next.js — discovery, portals
├── apps/api/       # NestJS + Prisma + PostgreSQL
├── apps/scanner/   # PWA puerta — manifest, cámara QR, scope por ScannerAccount; multi-fecha (V3.1 Etapa 7)
├── packages/shared/  # Zod schemas, contracts
└── docs/
```

**Producción:** VPS DonWeb (`yoteinvito.club`) + proyecto GCP `yoteinvito-1721413433327` (GCS privado `yti-prod-storage`; bucket público `yti-prod-public-assets`). **Storage V2 cerrado funcional en producción (2026-05-31).** Runbooks: `DONWEB_PRODUCTION_RUNBOOK.md` §24.9, `GOOGLE_CLOUD_RUNBOOK.md`, `GCS_STORAGE_STRATEGY.md` §22.

- **Web** → API via `ApiRepository`.
- **Shared** → single validation/contracts source.

---

## 3. Architecture

```
[Next.js Web] ──HTTP──► [NestJS API] ──Prisma──► [PostgreSQL]
                              │
                         [Redis] ← BullMQ (email)
```

- Auth: NextAuth (web) + JWT / `X-Dev-User-Id` (dev API).
- Default public tenant: `tenant-demo`.

---

## 4. Implemented Scope (high level)

### Public

- Home, explore, category detail pages, checkout (demo), tickets, referrers directory, referral redirect `/r/[code]`.
- **Legales:** `/legal/[slug]` (documentos publicados); footer con enlaces; aceptación en registro/checkout/portales — ver §5d.
- **Navbar V2 (2026-05):** navegación responsive modular (drawer mobile, carro con badge, menú usuario simplificado, portales con sidebar/mobile nav). **Sin selector de ciudad desde 2026-06-15** — filtro ciudad en `/explore` (`ExploreCityFilter`). Auditoría: `docs/audits/NAVBAR_RESPONSIVE_AUDIT.md`, `V3_1_STAGE_16_EXPLORE_CITY_FILTER_CLOSING.md`.
- **Footer público V2 (2026-05-24 + refresh 2026-06-23):** pie modular dark premium; variantes por ruta; contacto vía `GET /public/platform-config`; oculto en portales. Refresh `772a227`: layout marca / Instagram / contacto, legales inline, crédito desarrollador. Auditoría: `docs/audits/PUBLIC_FOOTER_CLOSING_AUDIT.md`.

### Rentals (Equipos y Rentals) — V2 cerrado (checklist)

- **Admin**: CRUD **locales** (store) with structured **opening hours** (JSON), contact fields (`whatsappPhone`, etc.); CRUD **products** per local (header image + gallery).
- **Public discovery**: cards con badge «Alquiler», subcategoría/local, sin fecha/entradas; explore/home/categoría con filtros subcategoría; copy anti-alojamiento (`lib/rentals/publicCopy.ts`).
- **Public detail**: hero cover, galería sin duplicar header, sidebar contacto/local, CTA «Consultar disponibilidad» (card + sticky mobile), horario solo en card del local — **not** event ticketing layout (`RentalProductDetailContent`, not `PlaceDetailView`).
- Data: `RentalLocation` + `Event` (`category: rental`, `rentalLocationId`, `subcategoryId`).

### Producer / Admin / Gastro / Hotel / Referrer

- **Producer (productoras / “Proveedores v2”)**: portal pulido (slices 1–10 en checklist V2): dashboard `/producer` (métricas, engagement, alertas de aprobación/rechazo admin vía `/me/notifications`), eventos por estado, create/edit (**multi-fecha V3.1 Etapa 7**), tandas, cortesías, referidos, **perfil por bloques** (`/producer/profile` + slug **auto-único** desde nombre), **comentarios** (`/producer/comments`), **usuarios scanner** (`/producer/scanners` + CTA PWA — V3.1 Etapa 5). Ficha pública `/producers/[id|slug]`. Valoraciones **comerciales** B2B. Navegación principal en **sidebar** del layout productor (sin duplicar accesos rápidos en dashboard).
- **Admin**: rol `ADMIN` en `User.role`; web `/admin/*` restringido a ADMIN; aprobación/rechazo de eventos notifica a productoras (in-app + email + push según preferencias). Inbox, **cola disputas** (`/admin/review-disputes`), **reporte reputación** (`/admin/reviews`), users, config, **rentals** locales/productos, **`/admin/legales`** (documentos versionados), audit. Cuenta maestro: `user:restore-master` + re-login.
- **Gastro V2 (cerrado):** portal `/gastro/*` (dashboard, contenido Prisma, descuentos, validaciones, **usuarios scanner** `/gastro/scanners`, valoraciones), ficha `/restaurants/[id]`, QR + scanner PWA con scope por local, follows + alertas descuento. Docs: `docs/gastro/`, `docs/audits/GASTRO_HOTELES_V2_AUDIT.md`, `docs/audits/V3_1_STAGE_5_CLOSING.md`.
- **Hoteles V2 (liviano, cerrado):** discovery Próximamente (sin gateway/carrusel); portal `/hotel` + `/hotel/editar`; ficha pública `/hoteles/[id]`; valoraciones `/hotel/valoraciones`; E2E `pnpm e2e:hotel` (`docs/hotel/HOTEL_E2E.md`).
- **Referidos V2 (cerrado):** propuesta → aceptación → acuerdo + link; comisión **% o fijo por entrada** al pagar; solicitud de pago y registro `mark-paid` (**liquidación manual externa**, sin custodia de fondos). Portales `/producer/referrals`, evento referrals, `/referrer`. Doc: `docs/referrals/REFERRALS_V2.md`; smoke `smoke:referrals`. Legacy `/me/commissions/request` convive (deprecación opcional).

### Portal usuario (`/me/*`)

- Migraciones: `user_portal_v1`, notificaciones, producer follows, **`UserPushSubscription`**; reventa marketplace **removida** (`remove_resale_marketplace`).
- Carrito persistido (`UserCart`), favoritos, eventos esperados, transferencias personales (`TicketTransferOffer`), bandeja notificaciones + **Web Push** (canal adicional, no reemplaza la bandeja).
- **V2.1.2:** inicio con alertas/recomendados; **Mi Carro**; preferencias (ciudad, categorías, productoras seguidas).
- **V2.1.3–V2.1.4:** activar push desde `/me/notifications`, preferencias por tipo de alerta, `deliver()` con deduplicación `PUSH`; transferencias y cron de reviews disparan push si corresponde.
- **V2.2 ticketera:** ticket comprador desde `TicketTemplate` o fallback premium; QR `yti:v1:` imprimible; estados visibles; validación scanner documentada en smokes.
- **Gastro follows:** seguir locales/restaurantes desde preferencias y ficha pública (`UserGastroFollow`).
- Smokes: `smoke:user-portal`, `smoke:notifications`, `smoke:producer-follows`, `smoke:referrals` + cleanup automático post-run.
- Doc detallada: `docs/user/USER_PORTAL.md`, `docs/user/TICKET_TRANSFER.md`, `docs/tickets/TICKET_CANVAS_STUDIO.md`.
- Checklist operativo: `docs/dev/Yo_Te_Invito_Checklist_V2_Produccion.md` (sincronizar con este archivo al cerrar ítems).

### Backend highlights

- Referidos V2: `ReferralCommercialProposal`, `ReferralCommercialAgreement`, `ReferralPaymentRequest`, comisión en `PAID` (`ReferralCommissionService`). Ver `docs/referrals/REFERRALS_V2.md`.
- Inbox → gastro discounts / review moderation / **cola de disputas de reseñas** (`REVIEW_DISPUTE_REQUEST` + modelo `ReviewDisputeRequest`).
- **Reviews V2** (checklist § Reviews cerrado): UI pública, perfil comentarista, filtros, cola admin disputas, notificaciones (`ReviewNotificationsService`), reporte admin (`GET /admin/reviews/report` + CSV). Ver `docs/reviews/REVIEWS_V2.md`; smoke `smoke:reviews`.
- Disputas con auditoría; ocultar del público al aceptar disputa (sin borrar reseña por defecto).
- Valoraciones B2B (`CommercialRelationshipReview`) — no mezclar con reseñas de eventos.
- Ticket templates (visual design JSON + QR zone rules).

---

## 5. Descubrimiento público — Estado cerrado (2026-05-22, Slices 1–8)

Bloque **Descubrimiento público** cerrado en checklist V2. Detalle: `docs/audits/PUBLIC_DISCOVERY_AUDIT.md`.

| Pieza | Estado |
|-------|--------|
| Gateway editorial (`/`, `/categorias`) | Cerrado — 2×2, sin hotel en grilla, footer home/explore |
| Home (`/home`) | Cerrado — 4 categorías, rails, metadata cards, hoteles “Próximamente” |
| Explore (`/explore`) | Cerrado — filtros URL, subcategoría, `fromPrice` / `producerName` |
| Categorías (`/categoria/*`) | Cerrado — hero, subcategorías, carruseles, cruzados |
| Metadata en cards | Cerrado — API + `ContentCard` |
| Visibilidad eventos vencidos | Cerrado — 1:00 AM día siguiente (AR) en `GET /public/events*` |
| Trending | Cerrado — `viewCount` + `rankingScore` en `/public/events/trending` |

**Fuera de este bloque:** pagos reales, storage imágenes, drift TS global (`registerPush`, etc.). Rentals V2 (WhatsApp, cards, subcategorías, anti-alojamiento, detalle mobile) cerrado en checklist § Rentals.

## 5z. Mejoras visuales V3.2 — código cerrado (2026-07-31, hotfixes 2026-08-30)

| Pieza | Estado |
|-------|--------|
| Checklist + auditorías por slice | Cerrado código — `Yo_Te_Invito_Checklist_V3_2_Mejoras_Visuales.md`, `docs/audits/V3_2_*` |
| Banners / transición / footer verde / cards / Gastro descuentos | Cerrado código |
| Suggest search | `GET /public/events/suggestions` |
| Ciudad buscable | `SearchableCombobox` en forms + Explore |
| Reviews UI | Caritas 1–5; persistencia 1–10 sin migración |
| Mapas lazy | Embed en `EventLocationModal` |
| Admin pendientes | `AdminPendingReviewSection` |
| Hero gastro descuentos | Hasta 3 descuentos vigentes en playlist |
| Event/Gastro discovery | **Próximamente** público; preview por rol — `category-availability.ts` |
| Hotfix cache HTML | `force-dynamic` + no-store — `V3_2_HOTFIX_PUBLIC_CACHE_CLOSING.md` |
| Hotfix roles owners | `b8dc571` — productora/gastro ven su vertical |
| Hotfix auth resend | `ff6f8e0` — `POST /auth/resend-verification-email` |
| Hotfix horarios overnight | `920c5d7` — `20:00→00:00` válido; error bajo horarios |
| QA browser V3.2 + hotfixes prod | Pendiente smoke manual |

## 5g. V3.3 — Mejoras funcionales y operativas (2026-08)

| Pieza | Estado |
|-------|--------|
| Etapa 0 — Auditoría backlog A1–F | Cerrada — `V3_3_FUNCTIONAL_OPERATIONS_DISCOVERY_AUDIT.md` |
| Etapa 1 — UX pública / mobile | Código implementado (`061e052`…`b01c31f`); QA manual pendiente |
| Etapa 2 — Avatar usuario | Código implementado (`4142d5e`…`b56599b`); QA manual acumulado pendiente |
| Etapa 3 — Scanner V3 | Código implementado (`b05bdff`…`198fc38`); migración DB smoke + QA manual pendientes |
| Etapa 4 — Gastro Multi-local + Approval | Código implementado (`612fd2d`…`ea79aa6`); QA manual + DB smoke pendientes |
| Etapa 5 — Descuentos Gastro V3 | Código implementado (`a757c76`…`c91c205`); QA manual + DB smoke pendientes |
| Etapa 6 — QR Studio | Código implementado (`4f3b07f`…`de4e07d`); QA manual + DB smoke pendientes |
| Etapa 7 — Actividades + Cupones QR | Código implementado (`01aa1a8`…`a494274`); DB smoke / Scanner DB / QA global pendientes |
| Etapa 8 — Campañas Email / WhatsApp | Código implementado (`9b4b7b5`…`39a8a0b`); DB smoke / Redis / SMTP live / QA global pendientes |
| Etapa 9 — Liquidaciones, Transferencias y Canjes | Código implementado (`a57df1e`…`b920553`); migration apply / DB integration / concurrency / QA global pendientes |
| Checklist V3.3 | `docs/dev/Yo_Te_Invito_Checklist_V3_3_Funcional_Operativa.md` |
| Cierre técnico Etapa 1 | `docs/audits/V3_3_STAGE_1_PUBLIC_MOBILE_CLOSING.md` |
| Cierre técnico Etapa 2 | `docs/audits/V3_3_STAGE_2_USER_AVATAR_CLOSING.md` |
| Cierre técnico Etapa 3 | `docs/audits/V3_3_STAGE_3_SCANNER_V3_CLOSING.md` |
| Cierre técnico Etapa 4 | `docs/audits/V3_3_STAGE_4_GASTRO_MULTI_LOCAL_CLOSING.md` |
| Arquitectura Etapa 4 | `docs/audits/V3_3_STAGE_4_GASTRO_MULTI_LOCAL_ARCHITECTURE.md` |
| Auditoría Etapa 5 | `docs/audits/V3_3_STAGE_5_GASTRO_DISCOUNTS_AUDIT.md` |
| Cierre técnico Etapa 5 | `docs/audits/V3_3_STAGE_5_GASTRO_DISCOUNTS_CLOSING.md` |
| Auditoría Etapa 6 | `docs/audits/V3_3_STAGE_6_QR_STUDIO_AUDIT.md` |
| Cierre técnico Etapa 6 | `docs/audits/V3_3_STAGE_6_QR_STUDIO_CLOSING.md` |
| Auditoría Etapa 7 | `docs/audits/V3_3_STAGE_7_ACTIVITY_COUPONS_AUDIT.md` |
| Cierre técnico Etapa 7 | `docs/audits/V3_3_STAGE_7_ACTIVITY_COUPONS_CLOSING.md` |
| Auditoría Etapa 8 | `docs/audits/V3_3_STAGE_8_CAMPAIGNS_AUDIT.md` |
| Cierre técnico Etapa 8 | `docs/audits/V3_3_STAGE_8_CAMPAIGNS_CLOSING.md` |
| Auditoría Etapa 9 | `docs/audits/V3_3_STAGE_9_SETTLEMENTS_AUDIT.md` |
| Cierre técnico Etapa 9 | `docs/audits/V3_3_STAGE_9_SETTLEMENTS_CLOSING.md` |
| Auth Scanner username | `docs/audits/V3_3_SCANNER_USERNAME_AUTH.md` |

**Decisiones Etapa 1:** rails subcategoría **≥5** (sin autoplay); cards descuento → ficha gastro; `/descuentos/[id]` conservada; OG descuentos; nav mobile Home+Explore; modales centrados; copy público **Actividades** con clave técnica **`excursion`** (`Event.category`, rutas `/excursiones`, API sin cambios).

**Etapa 2 — Avatar usuario:** almacenamiento GCS (`POST /uploads/public-image`, scope `user`); persistencia `User.preferences.avatarUrl` (sin migración); gestión en `/me/account`; visualización en navbar, reviews y perfil público `/users/[userId]`; **no** confundir con `ReferrerProfile.avatarUrl`.

**Etapa 3 — Scanner V3:** PWA **Yo Te Invito Scanner**; short codes manuales (tickets + gastro); cámara rápida; auth **username + password** para cuentas nuevas; legacy email + password compatible; `User.email` nullable a nivel DB (registro normal sigue exigiendo email); bypass `emailVerified` explícito solo `Role.SCANNER`; QR/scope/offline preservados.

**Etapa 4 — Gastro Multi-local + Approval:** una cuenta Gastro gestiona **N** `GastroProfile` independientes (sin `GastroOrganization`); nuevos perfiles → `PENDING` hasta aprobación admin; copy/snapshot ubicación+contactos vía `copyFromProfileId`; `GastroOwnershipService` centraliza ownership; `?profileId=` como contexto de navegación; descuentos resource-specific por `discountId` → `gastroProfileId`; API build restaurado tras hardening `User.email | null` (`user-contact.util.ts`); notificaciones aprobación/rechazo de perfil → **cerradas en Etapa 5 (A9)**.

**Etapa 5 — Descuentos Gastro V3:** descuento publicado `ACTIVE`/`APPROVED` + `pendingUpdate` opcional (sin versionado extra); edición material (incl. `type`/`value`) requiere re-aprobación sin bajar el publicado; soft archive `archivedAt`; expiry scheduler (`GastroDiscountExpiryService`, cron ON salvo flag `false`); admin create on-behalf (`POST /admin/gastronomicos/:profileId/descuentos`, `createdByOrigin=ADMIN`, status `ACTIVE`); notificaciones lifecycle descuento + perfil; ownership multi-local de Etapa 4 intacta. Migración `20260831140000_gastro_discount_v3_lifecycle` — smoke DB pendiente. Digest admin de vencidos → **Etapa 8**.

**Etapa 6 — QR Studio:** diseño visual del cupón QR separado de tickets. `GastroDiscount` → 0..1 `GastroDiscountTemplate` (Prisma propio; no `TicketTemplate`). Renderer `DiscountTemplateRenderer` + fallback `GastroDiscountQrCard`. Bindings canónicos obligatorios y visibles: QR + `discountValue` + `discountTitle` + `shortCode`. Presets JSON (Clásico/Minimal/Premium/Promoción). Studio `/gastro/descuentos/[id]/qr-studio`. Editar el diseño **no** toca `pendingUpdate`. Migración `20260831150000_gastro_discount_visual_template` — smoke DB pendiente.

**Etapa 7 — Actividades + Cupones QR:** copy público **Actividades**; técnico `Event.category = excursion`; rutas `/excursiones/*` (sin migrar a `/actividades/*`). `GastroDiscount` ≠ `ActivityCoupon` (no hay `GenericCoupon`). Cadena `Event(excursion)` → N `ActivityCoupon` → N `ActivityCouponClaim` → 0..1 `ActivityCouponValidation` (`claimId` unique). Sin FK a `EventOccurrence` (scope V1 = Event completo). Gestión **ADMIN only**. Claim → QR `yti:activity-coupon:v1:<couponId>:<token>` + short code `XXX-XXX` en `ActivityCouponClaim` (lookup por vertical; nunca first-match Gastro+Activity). Scanner `EXCURSION_OPERATOR` **operator-wide** (`canScannerAccessActivityCoupon`). `/me/descuentos` dos bloques. Metrics issued/used/unused/validations/use rate. Claim EMAIL `ACTIVITY_COUPON_QR` + IN_APP `ACTIVITY_COUPON_CLAIMED`. Custom QR Studio Activity **diferido**. Etapa 7 implementada; DB smoke / Scanner DB integration / QA global pendientes. Migraciones `20260831160000_activity_coupon_domain` + `20260831170000_activity_coupon_claimed_notification` — no aplicadas localmente (P1001). Hardening `a494274`.

**Etapa 8 — Campañas Email / WhatsApp:** arquitectura **transactional ≠ marketing** — `UserNotificationsService` / cola `emails` no es campaign engine; `NotificationDeliveryLog` no es tabla de campañas. Consent `UserMarketingPreference` (EMAIL/WA por canal; sin fila = no elegible; usuarios existentes sin opt-in por defecto). Unsubscribe token 64 hex; `GET /public/marketing/unsubscribe` read-only; `POST` mutación idempotente; `/baja-promos?token=...`; re-subscribe en `/me/account` → Comunicaciones. Campañas `AdminCampaign` + `AdminCampaignDelivery` (`unique(campaignId,userId,channel)`; `userId` `onDelete: SetNull`). Cola BullMQ `campaign-emails` (attempts 3, backoff 4s, ~4/s, concurrency 2); worker revalida consent/user/content/cancel; template `ADMIN_CAMPAIGN` sin tracking. WhatsApp **provider-ready / envío real NOT CONFIGURED**. Digest operativo vencidos cron **08:20 AR**; no requiere opt-in marketing. Migraciones `20260831180000_user_marketing_preference`, `20260831190000_admin_campaign_domain`, `20260831200000_admin_operational_digest_log` — no aplicadas localmente. Hardening `39a8a0b`.

**Etapa 9 — Liquidaciones, Transferencias y Canjes:** contabilidad operativa de usos Gastro/Activity validados — **no** pasarela, **no** API bancaria, **no** conciliación automática, **no** facturación fiscal. Cadena: acuerdo comercial histórico → settlement mensual (`periodKey` YYYY-MM AR) → allocation `CASH`/`BARTER` por validation (`@@unique([validationSource, validationId])`) → CASH: transferencias manuales + `CLOSED ≠ PAID` → BARTER: ledger append-only + funding cortesía Gastro (ADMIN). Money BigInt/string/Decimal. Reporting read-only. Activity crédito visible; consumo cortesía **diferido**. Migraciones `20260901120000`…`20260901200000` — apply NO EJECUTADO. Hardening `b920553`.

**Próximo:** cierre global V3.3 + QA manual acumulada (Etapas 1–9).

## 5a. Registro y onboarding por tipo de usuario — Estado cerrado (2026-05-24)

| Pieza | Estado |
|-------|--------|
| Wizard `/register` + legales SIGNUP | Cerrado — slices 1–14 |
| Schemas unificados signup/apply | Cerrado — `profile-onboarding.ts` |
| Email duplicado + ubicación hotel | Cerrado — slice 12.5 |
| Gastro provincia/ciudad (selects) | Cerrado — slice 12.6 |
| Rental signup | Excluido V2 — admin + CTA público |

Docs: `docs/onboarding/`, `docs/audits/REGISTER_ONBOARDING_AUDIT.md`. Checklist V2 § Registro y onboarding.

## 5b. Admin operativo — Estado cerrado (2026-05, Slices 1–5)

| Pieza | Estado |
|-------|--------|
| Dashboard `/admin` | Cerrado — KPIs `GET /admin/dashboard`, cola pendientes, accesos operativos |
| Eventos `/admin/eventos` | Cerrado — listado filtrado `GET /admin/events` |
| Usuarios `/admin/usuarios` | Cerrado — `GET /admin/users`, rol con confirmación; cuenta maestro protegida |
| Auditoría `/admin/auditoria` | Cerrado — `GET /admin/audit-logs` con filtros |
| Subcategorías `/admin/categorias` | Cerrado — CRUD 4 verticales; hoteles Próximamente |

Detalle API/UI: `BACKEND_CONTEXT.md`, `FRONTEND_CONTEXT.md`, checklist V2 § Admin operativo.

## 5c. Gastro y Hoteles V2 — Estado cerrado (2026-05-22)

| Vertical | Discovery | Portal | Público | QA |
|----------|-----------|--------|---------|-----|
| Gastro | **Próximamente** en discovery (V3.2); preview `GASTRO_OWNER` + `ADMIN`; portal `/gastro/*` operativo | `/gastro/*` operativo | `/restaurants/[id]`, `/gastronomicos/[id]` (owners preview) | `test:gastro-discount-qr`, `test:gastro-discount-scan` |
| Hoteles | Próximamente (sin tile gateway) | `/hotel`, `/hotel/editar` | `/hoteles/[id]` informativa | `pnpm e2e:hotel` (`E2E_HOTEL_*`, skip sin env) |

Checklist V2 § Gastro y Hoteles marcado. Auditoría: `docs/audits/GASTRO_HOTELES_V2_AUDIT.md`.

## 5e. Footer público V2 — Estado cerrado (2026-05-24, refresh 2026-06-23)

| Pieza | Estado |
|-------|--------|
| Variantes por ruta (`footerVisibility`, `RouteAwareFooter`) | Cerrado |
| UI full / minimal / hidden (`components/footer/*`) | Cerrado |
| Contacto público `GET /public/platform-config` | Cerrado |
| Sin doble pie `/categorias`, `/legal/*` | Cerrado |
| Legales + verticales + accesos + confianza | Cerrado |
| **Refresh layout** (`772a227`): marca, Instagram highlight, contacto, legales inline, dev credit | Cerrado |

Detalle: `docs/audits/PUBLIC_FOOTER_AUDIT.md`, cierre `PUBLIC_FOOTER_CLOSING_AUDIT.md`, smoke `PUBLIC_FOOTER_SMOKE.md`. Datos reales Instagram/contacto/desarrollador en prod OK (2026-06-23). Pendiente producto: publicación legales.

## 5f. Branding web — favicon, intro, share (2026-06-23)

| Pieza | Estado |
|-------|--------|
| Favicon / PWA icon | Cerrado — `/brand/logo.png` en metadata + manifest (`3fafa18`) |
| Intro splash | Cerrado — `logo_2.png`, sin audio, logo ~70% (`88e7bb7`) |
| Share OG/Twitter | Cerrado — `/brand/og-logo3-black-v2.png` (logo 3, negro); `/home` alineado (`ef6ef4b`) |
| Assets separados | Cerrado — intro ≠ favicon ≠ OG (`lib/seo/brandAssets.ts`) |

Share WhatsApp/OG verificado en prod (2026-06-23). Regenerar OG: `node apps/web/scripts/generate-og-share.mjs`.

## 5d. Legal Admin — Estado cerrado (2026-05-24)

| Pieza | Estado |
|-------|--------|
| Backend versionado + audit | Cerrado — draft/publish, una PUBLISHED por doc |
| Admin UI `/admin/legales` | Cerrado |
| Páginas públicas `/legal/*` | Cerrado |
| Aceptación `/me/legal/*` | Cerrado — por `documentVersionId` + contexto |
| Integración registro/checkout/footer/portales | Cerrado |
| QA + smokes `smoke:legal` | Cerrado (ejecutar con API + dev auth) |
| Import Markdown `seed:legal-content` | Cerrado — borradores desde `docs/legal/` |
| **Legales V2** — layout portales + listado admin | Cerrado — `PORTAL_BODY_CLASS`, tabla `min-w-[900px]` |
| **Redacción legal real** | Pendiente — publicar versiones aprobadas en admin |

Referencia: `docs/legal/LEGAL_ADMIN_MODULE.md`, `BACKEND_CONTEXT.md` §8, `FRONTEND_CONTEXT.md` §8e, `CONTEXT_PENDIENTES.md` § Legal Admin.

---

## 6. Gaps

See **`docs/context/CONTEXT_PENDIENTES.md`** (checkbox backlog).

Summary: real payments, image storage (vs data-URL), validación física ticket en staging, SEO/loading polish, E2E discovery automatizado, `smoke:gastro-discounts` npm unificado.

---

## 7. Product / Design

- Black background, green accent, white text.
- Premium, cinematic, discovery-first (Netflix-style rails).

---

## 8. Dev database & QA

| Acción | Comando |
|--------|---------|
| Limpiar contenido tenant (conserva Felipe) | `pnpm db:cleanup-content` / `-- --confirm` |
| Seed catálogo legal (idempotente) | `pnpm --filter api run seed:legal-documents` |
| Reset BD completo (peligroso) | `pnpm db:reset-dangerous -- --confirm` |
| Limpiar artefactos smokes | `pnpm --filter api run smoke:cleanup` / `-- --confirm` |
| Inventario scripts | `docs/dev/SCRIPTS.md` |

Script cleanup: `apps/api/prisma/scripts/cleanup-content.ts` (preserva `felipe.e.salom@gmail.com`). Reset total: `db:reset-dangerous -- --confirm`.

**Limpieza demo (hecho):** eliminados seeds masivos, LocalDB web, rutas `/dev/seed`, marketplace reventa, Next.js API routes locales de auth/admin. Scripts unificados bajo prefijos `user:*`, `smoke:*`, `seed:subcategories`.

Guías: `docs/guides/README.md`, `DEVELOPER_SCRIPTS_GUIDE.md`, `SMOKE_TESTS_GUIDE.md`, `DEMO_REMOVAL.md`. Histórico: `docs/archive/legacy/guides/`.

**GEO / Maps (etapa Georef 2026-06-23 + hotfixes):** provincias/localidades desde Georef Argentina (`GET /geo/provinces`, `GET /geo/localities`); dedupe por nombre normalizado; Google Geocoding solo para pin/coords (`POST /geo/resolve-address` con `query` compuesta incluyendo calle/altura); formularios con provincia/ciudad dinámica + localidad manual; dirección = calle/altura; pin actualizable (`mapEpoch` + `panTo`); fichas públicas sin duplicar ubicación. Commits hotfix: `ea53f72`, `5353ae2`. Doc: `docs/audits/GEO_MAPS_STAGE_CLOSING.md`. **Cerrado prod 2026-06-23:** keys VPS, restricciones IP, migrate deploy, QA Bariloche + «Ubicar en el mapa».

**Branding web (2026-06-23):** footer refresh `772a227`; favicon `/brand/logo.png`; share `/brand/og-logo3-black-v2.png`; intro `logo_2.png` sin sonido. Ver §5f.

**Google Cloud / Storage / SEO / Maps (bloque cerrado prod 2026-06-01):** GCP + GCS privado/público + backups; upload GCS en portales admin/productora/gastro/hotel; SEO técnico base + GSC; Maps con key prod, persistencia `googlePlaceId`/`province`, Ver ubicación, JSON-LD local. Docs: `docs/deploy/GOOGLE_CLOUD_RUNBOOK.md`, `GCS_STORAGE_STRATEGY.md`, `SEARCH_CONSOLE_SEO_RUNBOOK.md`, `docs/audits/MAPS_LOCATION_AUDIT.md`, `SEO_TECHNICAL_AUDIT.md`. Build VPS: `pnpm build` desde raíz (`db:generate` + `shared` + apps).

**Getnet Web Checkout Redirect (2026-06):** `feat/v1-s03-api-foundation` en VPS; redirect OK; webhook portal configurado; fix payload `payment.result.status` (`ed0cc3e`); pendiente deploy VPS + re-prueba pago/tickets; `main` sin merge. Ver [GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md](../payments/GETNET_WEBCHECKOUT_VPS_REDIRECT_SMOKE.md), [GETNET_WEBHOOK.md](../payments/GETNET_WEBHOOK.md).

**Eventos multi-fecha V3.1 (2026-06-10):** Etapa 7 cerrada (slices 7.1–7.10) — modelo `EventOccurrence`, flujo productora→checkout→tickets→scanner; compatibilidad single-date; §25.3 cambio de fecha → Etapa 8. Doc: `docs/audits/V3_1_STAGE_7_MULTI_DATE_EVENTS_CLOSING.md`.

**Hotfix multi-fecha ticket types (2026-06-15):** el formulario productora envía `occurrenceId` al crear tandas en eventos multi-fecha (`ea9c2d7`); backend ya validaba correctamente.

**Jornada 2026-06-15 / 2026-06-23:** scanner operativo, GEO + hotfixes, footer refresh, branding metadata, gastro QR cortesía, banners/ciudad Etapa 16, Getnet webhook fix — ver `CONTEXT_PENDIENTES.md` § Jornada y `AI_ENTRYPOINT.md` § Jornada.

---

## 9. AI Guidance

1. Extend existing patterns; avoid rewrites.
2. Use `packages/shared` + repository interfaces.
3. Small reversible slices.
4. Check `CONTEXT_PENDIENTES.md` before large work.

---

## References

- `docs/context/AI_ENTRYPOINT.md`
- `docs/context/NEXT_CHAT_HANDOFF.md`
- `docs/context/BACKEND_CONTEXT.md`
- `docs/context/FRONTEND_CONTEXT.md`
- `docs/dev/Yo_Te_Invito_Checklist_V2_Produccion.md`
- `docs/legal/LEGAL_ADMIN_MODULE.md`
- `docs/context/NEXT_CHAT_GETNET_WEBCHECKOUT_HANDOFF.md`
- `docs/payments/GETNET_WEBCHECKOUT_REDIRECT_CLOSING.md`
